/**
 * Server-only: dispatcher transaksional WhatsApp (via OpenWA self-hosted).
 *
 * Arsitektur & jaminan keamanan:
 * 1. Idempotensi dijamin oleh `public.wa_dispatch_log` (UNIQUE recipient_id + event + entity_id).
 * 2. Cut-off `GREATEST(config.activated_at, now() - 24 jam)` mencegah pengiriman massal ke pesanan
 *    historis lama saat fitur WhatsApp baru dinyalakan di produksi.
 * 3. Pesan dirakit dinamis saat kirim / retry; plaintext kode lisensi / password akun / kode Lhie
 *    TIDAK PERNAH disimpan ke `wa_dispatch_log` atau log aplikasi.
 * 4. Sebelum membaca kode/akun, server selalu memeriksa bahwa order tidak sedang direfund/batal.
 * 5. Kegagalan WhatsApp tidak pernah menggagalkan transaksi pembayaran atau fulfillment.
 */

import { SITE_ORIGIN } from "./seo-url";
import {
  OpenWaError,
  checkOpenWaNumber,
  ensureOpenWaSession,
  getOpenWaSession,
  readOpenWaRuntimeEnv,
  sendOpenWaText,
} from "./openwa.server";
import {
  DEFAULT_WA_TEMPLATES,
  formatDigitalDeliverySnippet,
  formatWaRupiah,
  maskWhatsAppPhone,
  normalizeWhatsAppDigits,
  renderWhatsAppTemplate,
  toOpenWaChatId,
  type WaDeliveryItemInput,
  type WaDispatchEvent,
  type WaGatewayConfigDTO,
} from "./whatsapp-openwa.shared";

export type WaDispatchSummary = { sent: number; skipped: number; failed: number };

const EMPTY_SUMMARY: WaDispatchSummary = { sent: 0, skipped: 0, failed: 0 };
const MAX_RETRY_ATTEMPTS = 3;
const BLOCKED_ORDER_STATUSES = new Set([
  "cancelled",
  "expired",
  "refund_requested",
  "refund_processing",
  "refunded",
  "disputed",
]);

type OrderLookupRow = {
  id: string;
  order_number: string;
  user_id: string;
  order_type: string;
  status: string;
  total: number | string;
  paid_at: string | null;
  order_items: Array<{
    id: string;
    name_snapshot: string;
    quantity: number;
    product_id: string | null;
    metadata: Record<string, unknown> | null;
  }> | null;
};

type ProfileLookupRow = {
  id: string;
  full_name: string | null;
  phone: string | null;
  whatsapp_notifications_enabled?: boolean | null;
};

function mergeSummary(
  target: WaDispatchSummary,
  res: { ok: boolean; skipped?: boolean },
): void {
  if (!res.ok) target.failed += 1;
  else if (res.skipped) target.skipped += 1;
  else target.sent += 1;
}

/** Baca konfigurasi gateway dari skema privat `wa_private.config` lewat RPC service_role. */
export async function loadWaGatewayConfig(): Promise<WaGatewayConfigDTO | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabaseAdmin as any).rpc("wa_read_config");
  if (error || !data) return null;
  const row = data as Partial<WaGatewayConfigDTO>;
  return {
    enabled: Boolean(row.enabled),
    activated_at: row.activated_at ?? new Date().toISOString(),
    session_name: row.session_name ?? "ebrystore-order",
    session_id: row.session_id ?? null,
    send_on_order_paid: row.send_on_order_paid ?? true,
    send_on_digital_ready: row.send_on_digital_ready ?? true,
    send_on_service_delivered: row.send_on_service_delivered ?? true,
    send_credentials_in_wa: row.send_credentials_in_wa ?? true,
    template_order_paid: row.template_order_paid || DEFAULT_WA_TEMPLATES.order_paid,
    template_digital_ready: row.template_digital_ready || DEFAULT_WA_TEMPLATES.digital_ready,
    template_service_delivered:
      row.template_service_delivered || DEFAULT_WA_TEMPLATES.service_delivered,
    updated_at: row.updated_at ?? new Date().toISOString(),
  };
}

/** Hitung batas waktu aman (maksimal 24 jam ke belakang & tidak lebih lama dari `activated_at`). */
function computeScanCutoffIso(activatedAtIso: string): string {
  const twentyFourHoursAgo = Date.now() - 24 * 60 * 60 * 1000;
  const activatedMs = Date.parse(activatedAtIso);
  const cutoffMs = Number.isFinite(activatedMs)
    ? Math.max(twentyFourHoursAgo, activatedMs)
    : twentyFourHoursAgo;
  return new Date(cutoffMs).toISOString();
}

/** Pastikan sesi OpenWA aktif (`ready`) sebelum memproses pengiriman batch. */
async function resolveReadySessionId(config: WaGatewayConfigDTO): Promise<string | null> {
  if (!readOpenWaRuntimeEnv()) return null;
  try {
    const session = config.session_id
      ? await getOpenWaSession(config.session_id)
      : await ensureOpenWaSession(config.session_name, null);
    if (!session || session.status !== "ready") return null;
    return session.id;
  } catch {
    return null;
  }
}

async function hasActiveRefund(orderId: string): Promise<boolean> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("refunds")
    .select("id, status")
    .eq("order_id", orderId)
    .not("status", "in", "(rejected,cancelled)")
    .limit(1);
  return Boolean(data && data.length > 0);
}

async function loadBuyerProfile(userId: string): Promise<ProfileLookupRow | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabaseAdmin as any)
    .from("profiles")
    .select("id, full_name, phone, whatsapp_notifications_enabled")
    .eq("id", userId)
    .maybeSingle();
  return (data as ProfileLookupRow | null) ?? null;
}

async function loadOrderWithItems(orderId: string): Promise<OrderLookupRow | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("orders")
    .select(
      "id, order_number, user_id, order_type, status, total, paid_at, order_items(id, name_snapshot, quantity, product_id, metadata)",
    )
    .eq("id", orderId)
    .maybeSingle();
  return (data as unknown as OrderLookupRow | null) ?? null;
}

/**
 * Bangun isi pesan `digital.ready` secara dinamis dari DB (kode stok, akun, Lhie terenkripsi,
 * atau ringkasan file + catatan pemakaian). Tidak pernah menuliskan nilai rahasia ke log.
 */
async function buildDigitalDeliveryItems(
  order: OrderLookupRow,
  includeCredentials: boolean,
): Promise<WaDeliveryItemInput[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const items = order.order_items ?? [];
  if (items.length === 0) return [];

  const productIds = Array.from(
    new Set(items.map((it) => it.product_id).filter((id): id is string => Boolean(id))),
  );

  const [productsRes, entitlementsRes, filesRes] = await Promise.all([
    productIds.length > 0
      ? supabaseAdmin
          .from("digital_products")
          .select("id, name, delivery_mode, code_kind, usage_notes")
          .in("id", productIds)
      : Promise.resolve({ data: [] }),
    supabaseAdmin
      .from("digital_entitlements")
      .select("id, order_item_id, product_id, revoked_at")
      .eq("order_id", order.id)
      .is("revoked_at", null),
    productIds.length > 0
      ? supabaseAdmin
          .from("digital_product_files")
          .select("product_id, original_name, assigned_entitlement_id, is_active")
          .in("product_id", productIds)
          .eq("is_active", true)
      : Promise.resolve({ data: [] }),
  ]);

  const productMap = new Map<
    string,
    { delivery_mode: string; code_kind: string | null; usage_notes: string | null }
  >();
  for (const p of (productsRes.data ?? []) as Array<{
    id: string;
    delivery_mode: string;
    code_kind: string | null;
    usage_notes: string | null;
  }>) {
    productMap.set(p.id, p);
  }

  const entitlements = (entitlementsRes.data ?? []) as Array<{
    id: string;
    order_item_id: string;
    product_id: string;
  }>;
  const entByOrderItem = new Map(entitlements.map((e) => [e.order_item_id, e]));
  const entitlementIds = entitlements.map((e) => e.id);

  // Cari kode lokal yang sudah di-assign ke entitlement pesanan ini
  const stockCodeByEnt = new Map<string, string>();
  if (includeCredentials && entitlementIds.length > 0) {
    const { data: stockRows } = await supabaseAdmin
      .from("product_stock_codes")
      .select("assigned_entitlement_id, code, status")
      .in("assigned_entitlement_id", entitlementIds)
      .eq("status", "assigned");
    for (const s of (stockRows ?? []) as Array<{
      assigned_entitlement_id: string | null;
      code: string;
    }>) {
      if (s.assigned_entitlement_id) {
        stockCodeByEnt.set(s.assigned_entitlement_id, s.code);
      }
    }
  }

  const files = (filesRes.data ?? []) as Array<{
    product_id: string;
    original_name: string;
    assigned_entitlement_id: string | null;
  }>;

  const built: WaDeliveryItemInput[] = [];
  for (const item of items) {
    const prod = item.product_id ? productMap.get(item.product_id) : undefined;
    const deliveryMode =
      prod?.delivery_mode ??
      (typeof item.metadata?.delivery_mode === "string" ? item.metadata.delivery_mode : "shared");
    const ent = entByOrderItem.get(item.id);

    let codeValue: string | null = null;
    if (deliveryMode === "code" && includeCredentials && ent) {
      codeValue = stockCodeByEnt.get(ent.id) ?? null;
      if (!codeValue) {
        // Fallback: cek delivery supplier Lhie terenkripsi
        try {
          const { readLhieCode } = await import("./lhie-runtime.server");
          codeValue = await readLhieCode(order.user_id, ent.id);
        } catch {
          codeValue = null;
        }
      }
    }

    const matchedFile =
      deliveryMode === "unique" && ent
        ? files.find((f) => f.assigned_entitlement_id === ent.id)
        : item.product_id
          ? files.find((f) => f.product_id === item.product_id && !f.assigned_entitlement_id)
          : undefined;

    built.push({
      productName: item.name_snapshot,
      quantity: item.quantity,
      deliveryMode,
      codeKind: prod?.code_kind ?? null,
      usageNotes: prod?.usage_notes ?? null,
      fileName: matchedFile?.original_name ?? null,
      codeValue,
    });
  }

  return built;
}

/** Rakit isi teks WhatsApp untuk event tertentu dari kondisi terbaru database. */
async function buildOrderWhatsAppMessage(
  order: OrderLookupRow,
  buyer: ProfileLookupRow,
  event: WaDispatchEvent,
  config: WaGatewayConfigDTO,
): Promise<{ text: string; templateName: string } | { skipReason: string }> {
  const itemName = order.order_items?.[0]?.name_snapshot ?? "Produk Digital Ebrystore";
  const buyerName = buyer.full_name?.trim() || "Pelanggan Ebrystore";
  const orderUrl = `${SITE_ORIGIN}/dashboard/pesanan/${order.id}`;
  const total = formatWaRupiah(Number(order.total));

  if (event === "order.paid") {
    let statusNote = "Pesanan Anda sedang diproses. Kami akan mengabari begitu siap.";
    if (order.order_type === "digital_product") {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: rec } = await (supabaseAdmin as any)
        .from("digital_order_receipts")
        .select("ready_at")
        .eq("order_id", order.id)
        .maybeSingle();
      statusNote = rec?.ready_at
        ? "Produk digital Anda sudah siap dan pesan aksesnya segera menyusul."
        : "Produk sedang disiapkan otomatis oleh sistem/supplier dan akan segera dikirim ke WhatsApp ini begitu siap.";
    } else {
      statusNote = "Tim / seller sedang memproses layanan pesanan Anda.";
    }
    return {
      templateName: "order-paid",
      text: renderWhatsAppTemplate(config.template_order_paid, {
        buyer_name: buyerName,
        order_number: order.order_number,
        product_name: itemName,
        total,
        status_note: statusNote,
        order_url: orderUrl,
      }),
    };
  }

  if (event === "digital.ready") {
    if (BLOCKED_ORDER_STATUSES.has(order.status) || (await hasActiveRefund(order.id))) {
      return { skipReason: "order_refund_or_cancelled" };
    }
    const items = await buildDigitalDeliveryItems(order, config.send_credentials_in_wa);
    const deliveryContent = formatDigitalDeliverySnippet(items, config.send_credentials_in_wa);
    return {
      templateName: "digital-ready",
      text: renderWhatsAppTemplate(config.template_digital_ready, {
        buyer_name: buyerName,
        order_number: order.order_number,
        product_name: itemName,
        total,
        delivery_content: deliveryContent,
        order_url: orderUrl,
      }),
    };
  }

  // service.delivered
  if (BLOCKED_ORDER_STATUSES.has(order.status)) {
    return { skipReason: "order_refund_or_cancelled" };
  }
  return {
    templateName: "service-delivered",
    text: renderWhatsAppTemplate(config.template_service_delivered, {
      buyer_name: buyerName,
      order_number: order.order_number,
      product_name: itemName,
      total,
      order_url: orderUrl,
    }),
  };
}

/**
 * Klaim idempoten lalu kirim satu event WhatsApp.
 * Memeriksa preferensi pembeli, format nomor, status terdaftar WA, lalu mengirim lewat OpenWA.
 */
async function claimAndSendOne(params: {
  order: OrderLookupRow;
  event: WaDispatchEvent;
  sessionId: string;
  config: WaGatewayConfigDTO;
  entityIdOverride?: string;
}): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  const { order, event, sessionId, config, entityIdOverride } = params;
  const entityId = entityIdOverride || order.id;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  // Cek sudah pernah tercatat sebelumnya (sent / skipped / pending)
  const { data: existing } = await sb
    .from("wa_dispatch_log")
    .select("id, status")
    .eq("recipient_id", order.user_id)
    .eq("event", event)
    .eq("entity_id", entityId)
    .maybeSingle();

  if (existing) {
    return { ok: true, skipped: true, reason: "already_logged" };
  }

  const buyer = await loadBuyerProfile(order.user_id);
  const digits = normalizeWhatsAppDigits(buyer?.phone);
  const maskedPhone = maskWhatsAppPhone(buyer?.phone);
  const templateLabel = event.replace(".", "-");

  // Opt-out atau nomor WA kosong -> catat `skipped` agar tidak dipindai ulang tiap menit
  if (!buyer || buyer.whatsapp_notifications_enabled === false) {
    await sb
      .from("wa_dispatch_log")
      .insert({
        recipient_id: order.user_id,
        recipient_phone_masked: maskedPhone,
        event,
        entity_type: "order",
        entity_id: entityId,
        order_number: order.order_number,
        template: templateLabel,
        status: "skipped",
        attempts: 0,
        error: "opted_out",
      })
      .select("id")
      .maybeSingle();
    return { ok: true, skipped: true, reason: "opted_out" };
  }

  if (!digits) {
    await sb
      .from("wa_dispatch_log")
      .insert({
        recipient_id: order.user_id,
        recipient_phone_masked: "-",
        event,
        entity_type: "order",
        entity_id: entityId,
        order_number: order.order_number,
        template: templateLabel,
        status: "skipped",
        attempts: 0,
        error: "no_phone_in_profile",
      })
      .select("id")
      .maybeSingle();
    return { ok: true, skipped: true, reason: "no_phone_in_profile" };
  }

  const built = await buildOrderWhatsAppMessage(order, buyer, event, config);
  if ("skipReason" in built) {
    await sb.from("wa_dispatch_log").insert({
      recipient_id: order.user_id,
      recipient_phone_masked: maskedPhone,
      event,
      entity_type: "order",
      entity_id: entityId,
      order_number: order.order_number,
      template: templateLabel,
      status: "skipped",
      attempts: 0,
      error: built.skipReason,
    });
    return { ok: true, skipped: true, reason: built.skipReason };
  }

  // Klaim atomik sebelum memanggil OpenWA (UNIQUE constraint mencegah pengiriman ganda)
  const { data: claimed, error: claimErr } = await sb
    .from("wa_dispatch_log")
    .insert({
      recipient_id: order.user_id,
      recipient_phone_masked: maskedPhone,
      event,
      entity_type: "order",
      entity_id: entityId,
      order_number: order.order_number,
      template: built.templateName,
      status: "pending",
      attempts: 1,
    })
    .select("id")
    .maybeSingle();

  if (claimErr) {
    if (claimErr.code === "23505") {
      return { ok: true, skipped: true, reason: "duplicate_claim" };
    }
    return { ok: false, reason: "claim_failed" };
  }

  const logId = claimed?.id as string | undefined;
  return executeSendOnLogRow({
    logId,
    sessionId,
    digits,
    text: built.text,
  });
}

async function executeSendOnLogRow(params: {
  logId: string | undefined;
  sessionId: string;
  digits: string;
  text: string;
}): Promise<{ ok: boolean; skipped?: boolean; reason?: string; messageId?: string }> {
  const { logId, sessionId, digits, text } = params;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  try {
    // Pra-cek nomor terdaftar di WhatsApp untuk menjaga reputasi akun anti-ban
    let targetChatId = toOpenWaChatId(digits);
    try {
      const checked = await checkOpenWaNumber(sessionId, digits);
      if (!checked.exists) {
        if (logId) {
          await sb
            .from("wa_dispatch_log")
            .update({ status: "skipped", error: "not_registered_on_whatsapp" })
            .eq("id", logId);
        }
        return { ok: true, skipped: true, reason: "not_registered_on_whatsapp" };
      }
      if (checked.whatsappId) {
        targetChatId = checked.whatsappId;
      }
    } catch (checkErr) {
      // Bila endpoint check sementara gagal 503, lanjut ke send-text atau biarkan gagal terkontrol
      if (checkErr instanceof OpenWaError && checkErr.status === 400) {
        if (logId) {
          await sb
            .from("wa_dispatch_log")
            .update({ status: "skipped", error: "invalid_whatsapp_number" })
            .eq("id", logId);
        }
        return { ok: true, skipped: true, reason: "invalid_whatsapp_number" };
      }
    }

    if (!targetChatId) {
      if (logId) {
        await sb
          .from("wa_dispatch_log")
          .update({ status: "skipped", error: "invalid_chat_id" })
          .eq("id", logId);
      }
      return { ok: true, skipped: true, reason: "invalid_chat_id" };
    }

    const sent = await sendOpenWaText(sessionId, targetChatId, text);
    if (logId) {
      await sb
        .from("wa_dispatch_log")
        .update({
          status: "sent",
          provider_message_id: sent.messageId,
          sent_at: new Date().toISOString(),
          error: null,
        })
        .eq("id", logId);
    }
    return { ok: true, messageId: sent.messageId };
  } catch (err) {
    const safeError =
      err instanceof OpenWaError ? `${err.code}: ${err.message}` : "OPENWA_SEND_FAILED";
    if (logId) {
      await sb
        .from("wa_dispatch_log")
        .update({
          status: "failed",
          error: safeError.slice(0, 240),
        })
        .eq("id", logId);
    }
    return { ok: false, reason: safeError };
  }
}

/**
 * Pindai dan kirim seluruh event WhatsApp yang siap dalam jendela aktif.
 * Aman dipanggil berkali-kali dari hook pembayaran, fulfillment Lhie/stok, dan cron.
 */
export async function dispatchWhatsAppOrders(limit = 15): Promise<WaDispatchSummary> {
  if (process.env.VITEST) return { ...EMPTY_SUMMARY };

  const config = await loadWaGatewayConfig();
  if (!config || !config.enabled) return { ...EMPTY_SUMMARY };

  const sessionId = await resolveReadySessionId(config);
  if (!sessionId) return { ...EMPTY_SUMMARY };

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const cutoffIso = computeScanCutoffIso(config.activated_at);
  const summary: WaDispatchSummary = { ...EMPTY_SUMMARY };

  // --- 1. Konfirmasi Pembayaran Lunas (`order.paid`) ---
  if (config.send_on_order_paid) {
    const { data: paidOrders } = await supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, user_id, order_type, status, total, paid_at, order_items(id, name_snapshot, quantity, product_id, metadata)",
      )
      .in("status", ["paid", "completed", "academic_review", "waiting_assignment", "in_progress"])
      .not("paid_at", "is", null)
      .gte("paid_at", cutoffIso)
      .order("paid_at", { ascending: false })
      .limit(limit);

    for (const order of (paidOrders ?? []) as unknown as OrderLookupRow[]) {
      const res = await claimAndSendOne({ order, event: "order.paid", sessionId, config });
      mergeSummary(summary, res);
    }
  }

  // --- 2. Produk Digital Siap (`digital.ready`) ---
  if (config.send_on_digital_ready) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: readyReceipts } = await (supabaseAdmin as any)
      .from("digital_order_receipts")
      .select(
        "order_id, ready_at, orders!inner(id, order_number, user_id, order_type, status, total, paid_at, order_items(id, name_snapshot, quantity, product_id, metadata))",
      )
      .not("ready_at", "is", null)
      .gte("ready_at", cutoffIso)
      .order("ready_at", { ascending: false })
      .limit(limit);

    for (const row of (readyReceipts ?? []) as unknown as Array<{ orders: OrderLookupRow }>) {
      if (!row.orders) continue;
      const res = await claimAndSendOne({
        order: row.orders,
        event: "digital.ready",
        sessionId,
        config,
      });
      mergeSummary(summary, res);
    }
  }

  // --- 3. Hasil Jasa Dikirim (`service.delivered`, mendukung versi revisi v2+) ---
  if (config.send_on_service_delivered) {
    const { data: svcRows } = await supabaseAdmin
      .from("marketplace_service_orders")
      .select(
        "order_id, work_state, latest_delivery_id, updated_at, orders!inner(id, order_number, user_id, order_type, status, total, paid_at, order_items(id, name_snapshot, quantity, product_id, metadata))",
      )
      .eq("work_state", "delivered")
      .not("latest_delivery_id", "is", null)
      .gte("updated_at", cutoffIso)
      .order("updated_at", { ascending: false })
      .limit(limit);

    for (const row of (svcRows ?? []) as unknown as Array<{
      latest_delivery_id: string | null;
      orders: OrderLookupRow;
    }>) {
      if (!row.orders) continue;
      const res = await claimAndSendOne({
        order: row.orders,
        event: "service.delivered",
        sessionId,
        config,
        entityIdOverride: row.latest_delivery_id ?? undefined,
      });
      mergeSummary(summary, res);
    }
  }

  return summary;
}

/** Kirim ulang log `failed` yang percobaannya masih < 3 (dipanggil oleh cron). */
export async function retryFailedWhatsApp(limit = 10): Promise<{ retried: number; sent: number }> {
  if (process.env.VITEST) return { retried: 0, sent: 0 };

  const config = await loadWaGatewayConfig();
  if (!config || !config.enabled) return { retried: 0, sent: 0 };

  const sessionId = await resolveReadySessionId(config);
  if (!sessionId) return { retried: 0, sent: 0 };

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;
  const { data: rows } = await sb
    .from("wa_dispatch_log")
    .select("id, entity_id, event, attempts")
    .eq("status", "failed")
    .lt("attempts", MAX_RETRY_ATTEMPTS)
    .order("updated_at", { ascending: true })
    .limit(limit);

  let retried = 0;
  let sent = 0;

  for (const row of (rows ?? []) as Array<{
    id: string;
    entity_id: string;
    event: WaDispatchEvent;
    attempts: number;
  }>) {
    retried += 1;
    const outcome = await resendWhatsAppLogById(row.id, { config, sessionId });
    if (outcome.ok && !outcome.skipped) sent += 1;
  }

  return { retried, sent };
}

/** Kirim ulang satu baris log secara manual dari Admin Dashboard atau retry cron. */
export async function resendWhatsAppLogById(
  logId: string,
  preloaded?: { config: WaGatewayConfigDTO; sessionId: string },
): Promise<{ ok: boolean; skipped?: boolean; error?: string; messageId?: string }> {
  const config = preloaded?.config ?? (await loadWaGatewayConfig());
  if (!config) return { ok: false, error: "Konfigurasi WhatsApp belum tersedia." };

  const sessionId = preloaded?.sessionId ?? (await resolveReadySessionId(config));
  if (!sessionId) return { ok: false, error: "Sesi OpenWA belum berstatus terhubung (ready)." };

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;
  const { data: row } = await sb
    .from("wa_dispatch_log")
    .select("id, recipient_id, entity_id, event, attempts")
    .eq("id", logId)
    .maybeSingle();

  if (!row) return { ok: false, error: "Log pengiriman tidak ditemukan." };

  const order = await loadOrderWithItems(row.entity_id as string);
  if (!order) return { ok: false, error: "Pesanan terkait tidak ditemukan." };

  const buyer = await loadBuyerProfile(order.user_id);
  const digits = normalizeWhatsAppDigits(buyer?.phone);
  if (!buyer || !digits) {
    await sb
      .from("wa_dispatch_log")
      .update({ status: "skipped", error: "no_phone_in_profile" })
      .eq("id", logId);
    return { ok: false, error: "Pembeli belum mengisi Nomor WhatsApp yang valid di profilnya." };
  }

  const built = await buildOrderWhatsAppMessage(order, buyer, row.event as WaDispatchEvent, config);
  if ("skipReason" in built) {
    await sb
      .from("wa_dispatch_log")
      .update({ status: "skipped", error: built.skipReason })
      .eq("id", logId);
    return { ok: false, error: `Pengiriman dilewati (${built.skipReason}).` };
  }

  await sb
    .from("wa_dispatch_log")
    .update({
      status: "pending",
      attempts: Number(row.attempts ?? 0) + 1,
      recipient_phone_masked: maskWhatsAppPhone(digits),
      error: null,
    })
    .eq("id", logId);

  const result = await executeSendOnLogRow({
    logId,
    sessionId,
    digits,
    text: built.text,
  });

  if (!result.ok) return { ok: false, error: result.reason ?? "Gagal mengirim pesan WhatsApp." };
  if (result.skipped) return { ok: true, skipped: true, error: result.reason };
  return { ok: true, messageId: result.messageId };
}
