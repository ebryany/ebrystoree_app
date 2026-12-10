/**
 * Server-only: dispatcher transaksional WhatsApp (via OpenWA self-hosted).
 *
 * Arsitektur & jaminan keamanan:
 * 1. Idempotensi dijamin oleh `public.wa_dispatch_log` (UNIQUE recipient_id + event + entity_id).
 * 2. Cut-off `GREATEST(config.activated_at, now() - 24 jam)` mencegah pengiriman massal ke pesanan
 *    historis lama saat fitur WhatsApp baru dinyalakan di produksi.
 * 3. Pesan dirakit dinamis saat kirim / retry dengan variasi kata deterministik berbasis seed
 *    (`event:entityId:recipientId`); plaintext kode lisensi / password akun / kode Lhie TIDAK PERNAH
 *    disimpan ke `wa_dispatch_log` atau log aplikasi.
 * 4. Sebelum membaca kode/akun, server selalu memeriksa bahwa order tidak sedang direfund/batal.
 * 5. Kegagalan WhatsApp tidak pernah menggagalkan transaksi checkout, pembayaran, atau fulfillment.
 */

import { SITE_ORIGIN } from "./seo-url";
import {
  OpenWaError,
  checkOpenWaNumber,
  ensureOpenWaSession,
  getOpenWaSession,
  readOpenWaRuntimeEnv,
  sendOpenWaImage,
  sendOpenWaText,
} from "./openwa.server";
import { renderQrisToWaPngBase64 } from "./wa-commerce-media.server";
import {
  renderWaOrderReceiptImage,
  resolveWaReceiptPaymentMethodLabel,
  type WaRenderedReceiptImage,
} from "./wa-order-receipt-image.server";
import {
  DEFAULT_WA_TEMPLATES,
  extractWaFirstName,
  formatDigitalDeliverySnippet,
  formatWaDeadlineWib,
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
const ORDER_CREATED_GRACE_MS = 2_800;
const CRON_AWAITING_MIN_AGE_MS = 5_000;

const BLOCKED_ORDER_STATUSES = new Set([
  "cancelled",
  "expired",
  "refund_requested",
  "refund_processing",
  "refunded",
  "disputed",
]);

export type OrderLookupRow = {
  id: string;
  order_number: string;
  user_id: string;
  order_type: string;
  status: string;
  subtotal?: number | string | null;
  admin_fee?: number | string | null;
  total: number | string;
  credit_used?: number | string | null;
  amount_due?: number | string | null;
  expired_at?: string | null;
  paid_at: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
  created_at?: string | null;
  order_items: Array<{
    id: string;
    name_snapshot: string;
    quantity: number;
    unit_price?: number | string | null;
    total?: number | string | null;
    product_id: string | null;
    store_id?: string | null;
    store_name_snapshot?: string | null;
    metadata: Record<string, unknown> | null;
  }> | null;
};

type ProfileLookupRow = {
  id: string;
  full_name: string | null;
  phone: string | null;
  whatsapp_notifications_enabled?: boolean | null;
};

type StoreOwnerRow = {
  id: string;
  name: string;
  owner_id: string | null;
  is_platform: boolean | null;
};

type TopupLookupRow = {
  id: string;
  topup_number: string;
  user_id: string;
  amount: number | string;
  status: string;
  provider: string | null;
  paid_at: string | null;
};

type CustomOrderLookupRow = {
  id: string;
  request_number: string;
  user_id: string;
  title: string;
  status: string;
  quoted_total: number | string | null;
  dp_percent: number | null;
  dp_amount: number | string | null;
  quoted_at: string | null;
};

type RefundLookupRow = {
  id: string;
  refund_number: string;
  order_id: string;
  customer_id: string;
  amount: number | string;
  status: string;
  processed_at: string | null;
  orders: { order_number: string } | null;
};

type BuiltWaMessage =
  | { text: string; templateName: string; image?: WaRenderedReceiptImage }
  | { skipReason: string };

const ORDER_SELECT_COLUMNS =
  "id, order_number, user_id, order_type, status, subtotal, admin_fee, total, credit_used, amount_due, expired_at, paid_at, completed_at, cancelled_at, cancellation_reason, created_at, order_items(id, name_snapshot, quantity, unit_price, total, product_id, store_id, store_name_snapshot, metadata)";

function mergeSummary(
  target: WaDispatchSummary,
  res: { ok: boolean; skipped?: boolean },
): void {
  if (!res.ok) target.failed += 1;
  else if (res.skipped) target.skipped += 1;
  else target.sent += 1;
}

function summarizeOrderProductLabel(order: OrderLookupRow): string {
  const items = order.order_items ?? [];
  const first = items[0]?.name_snapshot?.trim() || "Pesanan Ebrystore";
  if (items.length <= 1) return first;
  return `${first} (+${items.length - 1} item lainnya)`;
}

/** Baca konfigurasi gateway dari skema privat `wa_private.config` lewat RPC service_role. */
export async function loadWaGatewayConfig(): Promise<WaGatewayConfigDTO | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabaseAdmin as any).rpc("wa_read_config");
  if (error || !data) return null;
  const row = data as Partial<WaGatewayConfigDTO> & Record<string, unknown>;
  const schemaVersion =
    typeof row.schema_version === "number"
      ? row.schema_version
      : "send_on_order_cancelled" in row
        ? 3
        : "send_on_order_awaiting_payment" in row
          ? 2
          : 1;
  return {
    schema_version: schemaVersion,
    enabled: Boolean(row.enabled),
    activated_at: row.activated_at ?? new Date().toISOString(),
    session_name: row.session_name ?? "ebrystore-order",
    session_id: row.session_id ?? null,
    send_on_order_awaiting_payment: row.send_on_order_awaiting_payment ?? true,
    send_on_order_cancelled: row.send_on_order_cancelled ?? true,
    send_on_order_paid: row.send_on_order_paid ?? true,
    send_on_digital_ready: row.send_on_digital_ready ?? true,
    send_on_service_delivered: row.send_on_service_delivered ?? true,
    send_on_seller_new_order: row.send_on_seller_new_order ?? true,
    send_on_service_revision: row.send_on_service_revision ?? true,
    send_on_order_completed: row.send_on_order_completed ?? true,
    send_on_topup_paid: row.send_on_topup_paid ?? true,
    send_on_po_quoted: row.send_on_po_quoted ?? true,
    send_on_refund_completed: row.send_on_refund_completed ?? true,
    send_credentials_in_wa: row.send_credentials_in_wa ?? true,
    template_order_awaiting_payment:
      row.template_order_awaiting_payment || DEFAULT_WA_TEMPLATES.order_awaiting_payment,
    template_order_cancelled:
      row.template_order_cancelled || DEFAULT_WA_TEMPLATES.order_cancelled,
    template_order_paid: row.template_order_paid || DEFAULT_WA_TEMPLATES.order_paid,
    template_digital_ready: row.template_digital_ready || DEFAULT_WA_TEMPLATES.digital_ready,
    template_service_delivered:
      row.template_service_delivered || DEFAULT_WA_TEMPLATES.service_delivered,
    template_seller_new_order:
      row.template_seller_new_order || DEFAULT_WA_TEMPLATES.seller_new_order,
    template_service_revision:
      row.template_service_revision || DEFAULT_WA_TEMPLATES.service_revision,
    template_order_completed: row.template_order_completed || DEFAULT_WA_TEMPLATES.order_completed,
    template_topup_paid: row.template_topup_paid || DEFAULT_WA_TEMPLATES.topup_paid,
    template_po_quoted: row.template_po_quoted || DEFAULT_WA_TEMPLATES.po_quoted,
    template_refund_completed:
      row.template_refund_completed || DEFAULT_WA_TEMPLATES.refund_completed,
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

async function loadRecipientProfile(
  userId: string,
  orderId?: string,
): Promise<ProfileLookupRow | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;
  const { data } = await sb
    .from("profiles")
    .select("id, full_name, phone, whatsapp_notifications_enabled")
    .eq("id", userId)
    .maybeSingle();
  if (data) return data as ProfileLookupRow;

  // Fallback WA Guest Checkout: ambil nomor WA langsung dari `wa_cs_orders` untuk pesanan ini
  if (orderId) {
    const { data: guest } = await sb
      .from("wa_cs_orders")
      .select("phone_digits, guest_name")
      .eq("order_id", orderId)
      .maybeSingle();
    if (guest?.phone_digits) {
      return {
        id: userId,
        full_name: (guest.guest_name as string | null) ?? "Pembeli WhatsApp",
        phone: String(guest.phone_digits),
        whatsapp_notifications_enabled: true,
      };
    }
  }
  return null;
}

async function loadOrderWithItems(orderId: string): Promise<OrderLookupRow | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("orders")
    .select(ORDER_SELECT_COLUMNS)
    .eq("id", orderId)
    .maybeSingle();
  return (data as unknown as OrderLookupRow | null) ?? null;
}

async function loadOrderForDeliveryOrOrderId(entityId: string): Promise<OrderLookupRow | null> {
  const direct = await loadOrderWithItems(entityId);
  if (direct) return direct;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: delivery } = await supabaseAdmin
    .from("marketplace_service_deliveries")
    .select("order_id")
    .eq("id", entityId)
    .maybeSingle();
  if (!delivery?.order_id) return null;
  return loadOrderWithItems(String(delivery.order_id));
}

async function loadStoresMap(storeIds: string[]): Promise<Map<string, StoreOwnerRow>> {
  const unique = Array.from(new Set(storeIds.filter((s) => typeof s === "string" && s.length > 0)));
  const map = new Map<string, StoreOwnerRow>();
  if (unique.length === 0) return map;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("stores")
    .select("id, name, owner_id, is_platform")
    .in("id", unique);
  for (const row of (data ?? []) as StoreOwnerRow[]) {
    map.set(row.id, row);
  }
  return map;
}

/**
 * Rakit pengingat pesanan `order.awaiting_payment` secara murni (diekspos agar dapat diuji unit).
 * Mengembalikan `{ skipReason }` apabila pesanan sudah lunas/batal, tidak ada sisa tagihan, atau kedaluwarsa.
 */
export function buildAwaitingPaymentMessageFromOrder(params: {
  order: Pick<
    OrderLookupRow,
    "id" | "order_number" | "status" | "total" | "credit_used" | "amount_due" | "expired_at" | "order_items"
  >;
  recipientFullName: string | null | undefined;
  recipientId: string;
  template: string;
  nowMs?: number;
}): BuiltWaMessage {
  const { order, recipientFullName, recipientId, template, nowMs = Date.now() } = params;
  if (order.status !== "awaiting_payment") {
    return { skipReason: "order_no_longer_awaiting_payment" };
  }
  const totalNum = Math.round(Number(order.total) || 0);
  const creditUsedNum = Math.max(0, Math.round(Number(order.credit_used ?? 0) || 0));
  const rawDue =
    order.amount_due !== null && order.amount_due !== undefined
      ? Math.round(Number(order.amount_due) || 0)
      : Math.max(0, totalNum - creditUsedNum);

  if (rawDue <= 0) {
    return { skipReason: "zero_amount_due" };
  }

  if (order.expired_at) {
    const expMs = Date.parse(order.expired_at);
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      return { skipReason: "payment_window_expired" };
    }
  }

  const buyerFirst = extractWaFirstName(recipientFullName, "Kak");
  const productName = summarizeOrderProductLabel(order as OrderLookupRow);
  const orderUrl = `${SITE_ORIGIN}/dashboard/pesanan/${order.id}`;
  const amountDueLabel =
    creditUsedNum > 0
      ? `${formatWaRupiah(rawDue)} (setelah potong saldo ${formatWaRupiah(creditUsedNum)})`
      : formatWaRupiah(rawDue);
  const deadlineWib = formatWaDeadlineWib(order.expired_at ?? null);
  const deadlineLine = deadlineWib ? `\nBatas waktu bayar: ${deadlineWib}` : "";
  const seed = `order.awaiting_payment:${order.id}:${recipientId}`;

  return {
    templateName: "order-awaiting-payment",
    text: renderWhatsAppTemplate(
      template,
      {
        buyer_name: buyerFirst,
        order_number: order.order_number,
        product_name: productName,
        total: formatWaRupiah(totalNum),
        amount_due: amountDueLabel,
        deadline_line: deadlineLine,
        order_url: orderUrl,
      },
      seed,
    ),
  };
}

/**
 * Rakit pesan interaktif `order.cancelled` (baik pembatalan langsung oleh pembeli maupun
 * penutupan tagihan kedaluwarsa otomatis), lengkap dengan status pengembalian Saldo Ebrystore
 * apabila sebelumnya ada saldo parsial yang terpakai.
 */
export function buildCancelledOrderMessageFromOrder(params: {
  order: Pick<
    OrderLookupRow,
    | "id"
    | "order_number"
    | "status"
    | "total"
    | "credit_used"
    | "cancellation_reason"
    | "order_items"
  >;
  recipientFullName: string | null | undefined;
  recipientId: string;
  template: string;
}): BuiltWaMessage {
  const { order, recipientFullName, recipientId, template } = params;
  if (order.status !== "cancelled") {
    return { skipReason: "order_not_cancelled" };
  }

  const buyerFirst = extractWaFirstName(recipientFullName, "Kak");
  const productName = summarizeOrderProductLabel(order as OrderLookupRow);
  const orderUrl = `${SITE_ORIGIN}/dashboard/pesanan/${order.id}`;
  const totalNum = Math.round(Number(order.total) || 0);
  const creditUsedNum = Math.max(0, Math.round(Number(order.credit_used ?? 0) || 0));
  const rawReason = (order.cancellation_reason ?? "").replace(/\s+/g, " ").trim();
  const isAutoExpired = /^kedaluwarsa otomatis/i.test(rawReason);
  const seed = `order.cancelled:${order.id}:${recipientId}`;

  const cancelIntro = isAutoExpired
    ? renderWhatsAppTemplate(
        "{pesanan *{{product_name}}* otomatis ditutup karena batas waktu pembayaran telah berakhir.|tagihan untuk *{{product_name}}* sudah melewati tenggat bayar sehingga pesanan dibatalkan otomatis.|waktu pelunasan *{{product_name}}* telah habis dan status pesanannya kini ditutup.}",
        { product_name: productName },
        `${seed}:intro`,
      )
    : renderWhatsAppTemplate(
        "{pembatalan pesanan *{{product_name}}* sudah kami proses sesuai permintaanmu.|pesanan *{{product_name}}* milikmu resmi dibatalkan dan tagihannya sudah kami tutup.|kami sudah membatalkan pesanan *{{product_name}}* di akun Ebrystore milikmu.|permintaan pembatalan untuk *{{product_name}}* berhasil dicatat oleh sistem.}",
        { product_name: productName },
        `${seed}:intro`,
      );

  const noteParts: string[] = [];
  if (!isAutoExpired && rawReason.length > 0) {
    const cleanReason = rawReason.replace(/["\u2014]/g, "").slice(0, 160);
    if (cleanReason) {
      noteParts.push(`Catatan pembatalan: "${cleanReason}".`);
    }
  }
  if (creditUsedNum > 0) {
    noteParts.push(
      `Saldo Ebrystore sebesar *${formatWaRupiah(creditUsedNum)}* yang sempat terpakai sudah otomatis dikembalikan utuh ke dompet akunmu.`,
    );
  } else if (isAutoExpired) {
    noteParts.push("Tagihan QRIS atau instruksi bayar sebelumnya sudah dinonaktifkan.");
  } else {
    noteParts.push("Tidak ada dana yang terpotong dari akunmu untuk pesanan ini.");
  }

  return {
    templateName: "order-cancelled",
    text: renderWhatsAppTemplate(
      template,
      {
        buyer_name: buyerFirst,
        order_number: order.order_number,
        product_name: productName,
        total: formatWaRupiah(totalNum),
        cancel_intro: cancelIntro,
        status_note: noteParts.join(" "),
        order_url: orderUrl,
      },
      seed,
    ),
  };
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

/**
 * Render gambar Struk Transaksi Resmi Ebrystore (`awaiting_payment` atau `paid`) secara best-effort.
 * Mengembalikan `undefined` bila terjadi error agar pengiriman teks notifikasi WA tidak pernah gagal.
 */
type WaPpobJobSummary = {
  ref_id: string;
  buyer_sku_code: string;
  customer_no: string;
  display_name: string;
  brand: string;
  category: string;
  customer_label: string | null;
  state: string;
  provider_sn: string | null;
};

async function lookupPpobJobForOrderSafe(order: OrderLookupRow): Promise<WaPpobJobSummary | null> {
  const firstMeta = order.order_items?.[0]?.metadata;
  const isPpob = Boolean(firstMeta && firstMeta.ppob === true);
  if (!isPpob) return null;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabaseAdmin as any).rpc("digiflazz_get_order_job_internal", {
      _order_id: order.id,
    });
    if (error || !data || typeof data !== "object") return null;
    return data as WaPpobJobSummary;
  } catch {
    return null;
  }
}

async function buildWaOrderReceiptImageSafe(params: {
  order: OrderLookupRow;
  buyerName?: string | null;
  variant: "awaiting_payment" | "paid";
  ppobJob?: WaPpobJobSummary | null;
}): Promise<WaRenderedReceiptImage | undefined> {
  if (process.env.VITEST) return undefined;

  const { order, buyerName, variant } = params;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: payRow } = await supabaseAdmin
      .from("payments")
      .select("method, provider, expected_amount, paid_amount, qr_reference, expired_at, paid_at")
      .eq("order_id", order.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let qrRef: Record<string, unknown> | null = null;
    if (typeof payRow?.qr_reference === "string" && payRow.qr_reference.trim().startsWith("{")) {
      try {
        const parsed = JSON.parse(payRow.qr_reference) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          qrRef = parsed as Record<string, unknown>;
        }
      } catch {
        qrRef = null;
      }
    }

    const orderTotal = Math.max(0, Math.round(Number(order.total ?? 0)));
    const creditUsedRaw = Math.max(0, Math.round(Number(order.credit_used ?? 0)));
    const adminFee = Math.max(0, Math.round(Number(order.admin_fee ?? 0)));
    const rawAmountDue =
      order.amount_due !== null && order.amount_due !== undefined
        ? Math.max(0, Math.round(Number(order.amount_due)))
        : Math.max(0, orderTotal - creditUsedRaw);
    const subtotal =
      order.subtotal !== null && order.subtotal !== undefined && Number(order.subtotal) > 0
        ? Math.round(Number(order.subtotal))
        : Math.max(0, orderTotal - adminFee);

    const qrTotalCandidate = Number(qrRef?.totalPayment ?? qrRef?.total ?? 0);
    const qrFee = Number.isFinite(Number(qrRef?.fee)) ? Math.max(0, Math.round(Number(qrRef?.fee))) : 0;
    const qrUniqueCode = Number.isFinite(Number(qrRef?.uniqueCode))
      ? Math.max(0, Math.round(Number(qrRef?.uniqueCode)))
      : 0;

    const paidByFullCredit = creditUsedRaw > 0 && rawAmountDue <= 0;
    const baseDue = paidByFullCredit ? orderTotal : rawAmountDue > 0 ? rawAmountDue : orderTotal;

    let gatewayExtraFee = 0;
    let totalPayable = baseDue;
    if (!paidByFullCredit) {
      if (variant === "paid" && payRow?.paid_amount && Number(payRow.paid_amount) > baseDue) {
        totalPayable = Math.round(Number(payRow.paid_amount));
        gatewayExtraFee = Math.max(0, totalPayable - baseDue);
      } else if (Number.isFinite(qrTotalCandidate) && qrTotalCandidate > baseDue) {
        totalPayable = Math.round(qrTotalCandidate);
        gatewayExtraFee = Math.max(0, totalPayable - baseDue);
      }
    }

    const expiredAtIso =
      (typeof qrRef?.expiredAt === "string" && qrRef.expiredAt) ||
      payRow?.expired_at ||
      order.expired_at ||
      null;

    // Untuk Struk Tagihan web yang sudah memiliki QRIS aktif (DigitalPedia/SumoPod), sematkan QRIS tajam
    let qrPngBase64: string | null = null;
    if (variant === "awaiting_payment" && !paidByFullCredit && qrRef) {
      const expMs = expiredAtIso ? Date.parse(expiredAtIso) : Number.NaN;
      const isStillValid = Number.isNaN(expMs) || expMs > Date.now() + 60_000;
      if (isStillValid) {
        const qrImageUrl = typeof qrRef.qrImageUrl === "string" ? qrRef.qrImageUrl : null;
        const qrString = typeof qrRef.qrString === "string" ? qrRef.qrString : null;
        if (qrImageUrl || qrString) {
          const qrPng = await renderQrisToWaPngBase64({ qrImageUrl, qrString });
          qrPngBase64 = qrPng?.base64 ?? null;
        }
      }
    }

    const rawItems = order.order_items ?? [];
    const items = rawItems.map((it) => {
      const qty = Math.max(1, Math.trunc(Number(it.quantity ?? 1)));
      const lineTotal =
        it.total !== null && it.total !== undefined && Number(it.total) > 0
          ? Math.round(Number(it.total))
          : it.unit_price !== null && it.unit_price !== undefined && Number(it.unit_price) > 0
            ? Math.round(Number(it.unit_price) * qty)
            : rawItems.length === 1
              ? subtotal
              : 0;
      return {
        name: it.name_snapshot?.trim() || "Pesanan Ebrystore",
        quantity: qty,
        total: lineTotal,
      };
    });

    const paymentMethodLabel = resolveWaReceiptPaymentMethodLabel(
      payRow?.method ?? null,
      payRow?.provider ?? null,
      creditUsedRaw,
      rawAmountDue,
    );

    const ppobJob = params.ppobJob !== undefined ? params.ppobJob : await lookupPpobJobForOrderSafe(order);
    const firstMeta = order.order_items?.[0]?.metadata;
    const ppobInfo =
      ppobJob || (firstMeta && firstMeta.ppob === true && typeof firstMeta.customer_no === "string")
        ? {
            customerNo: ppobJob?.customer_no ?? String(firstMeta?.customer_no ?? ""),
            skuCode: ppobJob?.buyer_sku_code ?? (typeof firstMeta?.buyer_sku_code === "string" ? firstMeta.buyer_sku_code : null),
            serialNumber: ppobJob?.provider_sn ?? null,
            customerLabel: ppobJob?.customer_label ?? (typeof firstMeta?.customer_label === "string" ? firstMeta.customer_label : null),
          }
        : null;

    return await renderWaOrderReceiptImage({
      variant,
      orderNumber: order.order_number,
      buyerName: buyerName ?? null,
      timestampIso:
        variant === "paid"
          ? payRow?.paid_at ?? order.paid_at ?? new Date().toISOString()
          : order.created_at ?? new Date().toISOString(),
      expiredAtIso: variant === "awaiting_payment" ? expiredAtIso : null,
      paymentMethodLabel,
      items,
      subtotal,
      adminFee,
      gatewayExtraFee,
      creditUsed: paidByFullCredit ? 0 : creditUsedRaw,
      totalPayable,
      hasUniqueCodeOrFee: gatewayExtraFee > 0 || qrFee > 0 || qrUniqueCode > 0,
      qrPngBase64,
      ppobInfo,
    });
  } catch {
    return undefined;
  }
}

/** Rakit isi teks WhatsApp untuk seluruh event berbasis `orders` (Pembeli maupun Seller). */
async function buildOrderWhatsAppMessage(params: {
  order: OrderLookupRow;
  recipient: ProfileLookupRow;
  event: WaDispatchEvent;
  config: WaGatewayConfigDTO;
  entityId: string;
  revisionContext?: { revisionUsed?: number | null; revisionLimit?: number | null; dueAt?: string | null };
}): Promise<BuiltWaMessage> {
  const { order, recipient, event, config, entityId, revisionContext } = params;
  const itemName = summarizeOrderProductLabel(order);
  const recipientFirst = extractWaFirstName(recipient.full_name, "Kak");
  const buyerOrderUrl = `${SITE_ORIGIN}/dashboard/pesanan/${order.id}`;
  const total = formatWaRupiah(Number(order.total));
  const seed = `${event}:${entityId}:${recipient.id}`;

  if (event === "order.awaiting_payment") {
    // Pesanan yang dibuat lewat Bot WA sudah langsung menerima gambar Struk Tagihan + QRIS seketika saat BELI
    if (!process.env.VITEST) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: waBotOrder } = await (supabaseAdmin as any)
        .from("wa_cs_orders")
        .select("order_id")
        .eq("order_id", order.id)
        .maybeSingle();
      if (waBotOrder?.order_id) {
        return { skipReason: "wa_bot_already_sent_qris_receipt" };
      }
    }

    const built = buildAwaitingPaymentMessageFromOrder({
      order,
      recipientFullName: recipient.full_name,
      recipientId: recipient.id,
      template: config.template_order_awaiting_payment,
    });
    if ("skipReason" in built) return built;

    const receiptImage = await buildWaOrderReceiptImageSafe({
      order,
      buyerName: recipient.full_name,
      variant: "awaiting_payment",
    });
    return receiptImage ? { ...built, image: receiptImage } : built;
  }

  if (event === "order.cancelled") {
    return buildCancelledOrderMessageFromOrder({
      order,
      recipientFullName: recipient.full_name,
      recipientId: recipient.id,
      template: config.template_order_cancelled,
    });
  }

  if (event === "order.paid") {
    const ppobJob = await lookupPpobJobForOrderSafe(order);
    let statusNote = "Pesananmu sedang diproses dan kami akan mengabari begitu siap.";
    if (ppobJob) {
      if (ppobJob.state === "succeeded" && ppobJob.provider_sn) {
        statusNote = `Pengisian TerasPPOB ke ${ppobJob.customer_no} berhasil. SN/Token: ${ppobJob.provider_sn}`;
      } else if (ppobJob.state === "succeeded") {
        statusNote = `Pengisian TerasPPOB ke ${ppobJob.customer_no} telah berhasil diproses.`;
      } else {
        statusNote = `Pembayaran TerasPPOB lunas. Pengisian ke ${ppobJob.customer_no} sedang diproses dan SN/Token akan segera dikirim begitu selesai.`;
      }
    } else if (order.order_type === "digital_product") {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: rec } = await (supabaseAdmin as any)
        .from("digital_order_receipts")
        .select("ready_at")
        .eq("order_id", order.id)
        .maybeSingle();
      statusNote = rec?.ready_at
        ? "Produk digitalmu sudah siap diakses dan rincian aksesnya segera menyusul."
        : "Sistem sedang menyiapkan akses produk digitalmu secara otomatis dan akan mengirimkannya ke WhatsApp ini begitu siap.";
    } else if (order.order_type === "marketplace_service") {
      statusNote =
        "Dana pesanan diamankan di Rekber Ebrystore dan seller sudah diberitahu untuk segera memulai pengerjaan.";
    } else {
      statusNote = "Tim layanan Ebrystore sedang meninjau brief dan menyiapkan pengerjaan pesananmu.";
    }
    const receiptImage = await buildWaOrderReceiptImageSafe({
      order,
      buyerName: recipient.full_name,
      variant: "paid",
      ppobJob,
    });
    return {
      templateName: "order-paid",
      text: renderWhatsAppTemplate(
        config.template_order_paid,
        {
          buyer_name: recipientFirst,
          order_number: order.order_number,
          product_name: itemName,
          total,
          amount_due: formatWaRupiah(0),
          status_note: statusNote,
          order_url: buyerOrderUrl,
        },
        seed,
      ),
      ...(receiptImage ? { image: receiptImage } : {}),
    };
  }

  if (event === "digital.ready") {
    if (BLOCKED_ORDER_STATUSES.has(order.status) || (await hasActiveRefund(order.id))) {
      return { skipReason: "order_refund_or_cancelled" };
    }
    const ppobJob = await lookupPpobJobForOrderSafe(order);
    if (ppobJob) {
      const lines = [
        `Produk: ${ppobJob.display_name}`,
        `Tujuan: ${ppobJob.customer_no}`,
        ...(ppobJob.customer_label ? [`Pelanggan: ${ppobJob.customer_label}`] : []),
        `Ref: ${ppobJob.ref_id}`,
        ...(ppobJob.provider_sn ? [`SN / Token: ${ppobJob.provider_sn}`] : []),
      ];
      const receiptImage = await buildWaOrderReceiptImageSafe({
        order,
        buyerName: recipient.full_name,
        variant: "paid",
        ppobJob,
      });
      return {
        templateName: "digital-ready",
        text: renderWhatsAppTemplate(
          config.template_digital_ready,
          {
            buyer_name: recipientFirst,
            order_number: order.order_number,
            product_name: itemName,
            total,
            delivery_content: lines.join("\n"),
            order_url: buyerOrderUrl,
          },
          seed,
        ),
        ...(receiptImage ? { image: receiptImage } : {}),
      };
    }
    const items = await buildDigitalDeliveryItems(order, config.send_credentials_in_wa);
    const deliveryContent = formatDigitalDeliverySnippet(items, config.send_credentials_in_wa);
    return {
      templateName: "digital-ready",
      text: renderWhatsAppTemplate(
        config.template_digital_ready,
        {
          buyer_name: recipientFirst,
          order_number: order.order_number,
          product_name: itemName,
          total,
          delivery_content: deliveryContent,
          order_url: buyerOrderUrl,
        },
        seed,
      ),
    };
  }

  if (event === "service.delivered") {
    if (BLOCKED_ORDER_STATUSES.has(order.status)) {
      return { skipReason: "order_refund_or_cancelled" };
    }
    return {
      templateName: "service-delivered",
      text: renderWhatsAppTemplate(
        config.template_service_delivered,
        {
          buyer_name: recipientFirst,
          order_number: order.order_number,
          product_name: itemName,
          total,
          order_url: buyerOrderUrl,
        },
        seed,
      ),
    };
  }

  if (event === "seller.new_order") {
    if (BLOCKED_ORDER_STATUSES.has(order.status)) {
      return { skipReason: "order_refund_or_cancelled" };
    }
    const isService = order.order_type === "marketplace_service";
    const sellerUrl = isService
      ? `${SITE_ORIGIN}/seller/jasa-pesanan`
      : `${SITE_ORIGIN}/seller/pesanan`;
    const statusNote = isService
      ? "Tinjau kebutuhan (requirements) pembeli dan mulai pengerjaan sesuai SLA agar dana Rekber lancar dicairkan."
      : "Pengiriman produk digital berjalan otomatis, pantau status penerimaan pembeli melalui Dashboard Seller.";
    return {
      templateName: "seller-new-order",
      text: renderWhatsAppTemplate(
        config.template_seller_new_order,
        {
          buyer_name: recipientFirst,
          order_number: order.order_number,
          product_name: itemName,
          total,
          status_note: statusNote,
          order_url: sellerUrl,
        },
        seed,
      ),
    };
  }

  if (event === "service.revision_requested") {
    if (BLOCKED_ORDER_STATUSES.has(order.status)) {
      return { skipReason: "order_refund_or_cancelled" };
    }
    let revUsed = revisionContext?.revisionUsed ?? null;
    let revLimit = revisionContext?.revisionLimit ?? null;
    let dueAt = revisionContext?.dueAt ?? null;
    if (revUsed === null && revLimit === null) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: contract } = await supabaseAdmin
        .from("marketplace_service_orders")
        .select("revision_used, revision_limit, due_at")
        .eq("order_id", order.id)
        .maybeSingle();
      revUsed = contract?.revision_used ?? null;
      revLimit = contract?.revision_limit ?? null;
      dueAt = contract?.due_at ?? null;
    }
    const parts: string[] = [];
    if (typeof revUsed === "number" && typeof revLimit === "number" && revLimit > 0) {
      parts.push(`Kuota revisi terpakai: ${revUsed} dari ${revLimit}.`);
    }
    const dueWib = formatWaDeadlineWib(dueAt);
    if (dueWib) {
      parts.push(`Tenggat pengerjaan: ${dueWib}.`);
    }
    const statusNote =
      parts.length > 0
        ? parts.join(" ")
        : "Buka ruang pesanan jasa untuk membaca catatan revisi lengkap dari pembeli.";
    return {
      templateName: "service-revision",
      text: renderWhatsAppTemplate(
        config.template_service_revision,
        {
          buyer_name: recipientFirst,
          order_number: order.order_number,
          product_name: itemName,
          total,
          status_note: statusNote,
          order_url: `${SITE_ORIGIN}/seller/jasa-pesanan`,
        },
        seed,
      ),
    };
  }

  // order.completed (dana Rekber diteruskan ke Saldo Toko Seller)
  if (order.status !== "completed" || BLOCKED_ORDER_STATUSES.has(order.status)) {
    return { skipReason: "order_not_completed" };
  }
  if (await hasActiveRefund(order.id)) {
    return { skipReason: "order_refund_or_cancelled" };
  }
  return {
    templateName: "order-completed",
    text: renderWhatsAppTemplate(
      config.template_order_completed,
      {
        buyer_name: recipientFirst,
        order_number: order.order_number,
        product_name: itemName,
        total,
        order_url: `${SITE_ORIGIN}/seller/keuangan`,
      },
      seed,
    ),
  };
}

function buildTopupWhatsAppMessage(
  topup: TopupLookupRow,
  recipient: ProfileLookupRow,
  config: WaGatewayConfigDTO,
): BuiltWaMessage {
  if (topup.status !== "paid") return { skipReason: "topup_not_paid" };
  const seed = `topup.paid:${topup.id}:${recipient.id}`;
  return {
    templateName: "topup-paid",
    text: renderWhatsAppTemplate(
      config.template_topup_paid,
      {
        buyer_name: extractWaFirstName(recipient.full_name, "Kak"),
        order_number: topup.topup_number,
        product_name: "Saldo Ebrystore",
        total: formatWaRupiah(Number(topup.amount)),
        order_url: `${SITE_ORIGIN}/dashboard/saldo`,
      },
      seed,
    ),
  };
}

function buildPoQuotedWhatsAppMessage(
  po: CustomOrderLookupRow,
  recipient: ProfileLookupRow,
  config: WaGatewayConfigDTO,
): BuiltWaMessage {
  if (po.status !== "quoted" || !po.quoted_total) {
    return { skipReason: "po_not_in_quoted_state" };
  }
  const dpAmountNum = Number(po.dp_amount ?? 0);
  const dpLine =
    po.dp_percent && dpAmountNum > 0
      ? `\nUang muka (DP ${po.dp_percent}%): *${formatWaRupiah(dpAmountNum)}*`
      : "";
  const seed = `po.quoted:${po.id}:${recipient.id}`;
  return {
    templateName: "po-quoted",
    text: renderWhatsAppTemplate(
      config.template_po_quoted,
      {
        buyer_name: extractWaFirstName(recipient.full_name, "Kak"),
        order_number: po.request_number,
        product_name: po.title?.trim() || "Permintaan Pre-Order Custom",
        total: formatWaRupiah(Number(po.quoted_total)),
        deadline_line: dpLine,
        order_url: `${SITE_ORIGIN}/dashboard/po/${po.id}`,
      },
      seed,
    ),
  };
}

function buildRefundCompletedWhatsAppMessage(
  refund: RefundLookupRow,
  recipient: ProfileLookupRow,
  config: WaGatewayConfigDTO,
): BuiltWaMessage {
  if (refund.status !== "completed") {
    return { skipReason: "refund_not_completed" };
  }
  const refOrderNo = refund.orders?.order_number?.trim();
  const statusNote = refOrderNo
    ? `Terkait pesanan *${refOrderNo}* (nomor pengajuan *${refund.refund_number}*).`
    : `Nomor referensi pengembalian: *${refund.refund_number}*.`;
  const seed = `refund.completed:${refund.id}:${recipient.id}`;
  return {
    templateName: "refund-completed",
    text: renderWhatsAppTemplate(
      config.template_refund_completed,
      {
        buyer_name: extractWaFirstName(recipient.full_name, "Kak"),
        order_number: refund.refund_number,
        product_name: refOrderNo ? `Pesanan ${refOrderNo}` : "Pengembalian Dana",
        total: formatWaRupiah(Number(refund.amount)),
        status_note: statusNote,
        order_url: `${SITE_ORIGIN}/dashboard/pesanan/${refund.order_id}`,
      },
      seed,
    ),
  };
}

/**
 * Klaim idempoten lalu kirim satu event WhatsApp untuk entitas apa pun
 * (`order`, `credit_topup`, `custom_order`, atau `refund`).
 */
async function claimAndSendEntityEvent(params: {
  recipientId: string;
  event: WaDispatchEvent;
  entityType: "order" | "credit_topup" | "custom_order" | "refund";
  entityId: string;
  referenceNumber: string | null;
  sessionId: string;
  buildMessage: (recipient: ProfileLookupRow) => Promise<BuiltWaMessage> | BuiltWaMessage;
}): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  const {
    recipientId,
    event,
    entityType,
    entityId,
    referenceNumber,
    sessionId,
    buildMessage,
  } = params;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  const { data: existing } = await sb
    .from("wa_dispatch_log")
    .select("id, status")
    .eq("recipient_id", recipientId)
    .eq("event", event)
    .eq("entity_id", entityId)
    .maybeSingle();

  if (existing) {
    return { ok: true, skipped: true, reason: "already_logged" };
  }

  const recipient = await loadRecipientProfile(
    recipientId,
    entityType === "order" ? entityId : undefined,
  );
  const digits = normalizeWhatsAppDigits(recipient?.phone);
  const maskedPhone = maskWhatsAppPhone(recipient?.phone);
  const templateLabel = event.replace(/\./g, "-");

  // Opt-out atau nomor WA kosong -> catat `skipped` agar tidak dipindai ulang tiap menit
  if (!recipient || recipient.whatsapp_notifications_enabled === false) {
    const { error: skipErr } = await sb
      .from("wa_dispatch_log")
      .insert({
        recipient_id: recipientId,
        recipient_phone_masked: maskedPhone,
        event,
        entity_type: entityType,
        entity_id: entityId,
        order_number: referenceNumber,
        template: templateLabel,
        status: "skipped",
        attempts: 0,
        error: "opted_out",
      })
      .select("id")
      .maybeSingle();
    if (skipErr?.code === "23514") {
      return { ok: true, skipped: true, reason: "migration_v2_pending" };
    }
    return { ok: true, skipped: true, reason: "opted_out" };
  }

  if (!digits) {
    const { error: skipErr } = await sb
      .from("wa_dispatch_log")
      .insert({
        recipient_id: recipientId,
        recipient_phone_masked: "-",
        event,
        entity_type: entityType,
        entity_id: entityId,
        order_number: referenceNumber,
        template: templateLabel,
        status: "skipped",
        attempts: 0,
        error: "no_phone_in_profile",
      })
      .select("id")
      .maybeSingle();
    if (skipErr?.code === "23514") {
      return { ok: true, skipped: true, reason: "migration_v2_pending" };
    }
    return { ok: true, skipped: true, reason: "no_phone_in_profile" };
  }

  const built = await buildMessage(recipient);
  if ("skipReason" in built) {
    await sb.from("wa_dispatch_log").insert({
      recipient_id: recipientId,
      recipient_phone_masked: maskedPhone,
      event,
      entity_type: entityType,
      entity_id: entityId,
      order_number: referenceNumber,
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
      recipient_id: recipientId,
      recipient_phone_masked: maskedPhone,
      event,
      entity_type: entityType,
      entity_id: entityId,
      order_number: referenceNumber,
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
    // Bila migrasi SQL v2 belum dijalankan di DB produksi, jangan gagalkan siklus event v1 lainnya
    if (claimErr.code === "23514") {
      return { ok: true, skipped: true, reason: "migration_v2_pending" };
    }
    return { ok: false, reason: "claim_failed" };
  }

  const logId = claimed?.id as string | undefined;
  return executeSendOnLogRow({
    logId,
    sessionId,
    digits,
    text: built.text,
    image: built.image,
  });
}

async function claimAndSendOrderEvent(params: {
  order: OrderLookupRow;
  recipientId?: string;
  event: WaDispatchEvent;
  sessionId: string;
  config: WaGatewayConfigDTO;
  entityIdOverride?: string;
  revisionContext?: { revisionUsed?: number | null; revisionLimit?: number | null; dueAt?: string | null };
}): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  const {
    order,
    recipientId = order.user_id,
    event,
    sessionId,
    config,
    entityIdOverride,
    revisionContext,
  } = params;
  const entityId = entityIdOverride || order.id;
  return claimAndSendEntityEvent({
    recipientId,
    event,
    entityType: "order",
    entityId,
    referenceNumber: order.order_number,
    sessionId,
    buildMessage: (recipient) =>
      buildOrderWhatsAppMessage({
        order,
        recipient,
        event,
        config,
        entityId,
        revisionContext,
      }),
  });
}

async function executeSendOnLogRow(params: {
  logId: string | undefined;
  sessionId: string;
  digits: string;
  text: string;
  image?: WaRenderedReceiptImage;
}): Promise<{ ok: boolean; skipped?: boolean; reason?: string; messageId?: string }> {
  const { logId, sessionId, digits, text, image } = params;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  try {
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

    let sent: { messageId: string };
    if (image) {
      try {
        sent = await sendOpenWaImage(sessionId, {
          chatId: targetChatId,
          base64: image.base64,
          mimetype: image.mimetype,
          filename: image.filename,
          caption: text.slice(0, 1024),
        });
      } catch {
        sent = await sendOpenWaText(sessionId, targetChatId, text);
      }
    } else {
      sent = await sendOpenWaText(sessionId, targetChatId, text);
    }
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
 * Kirim notifikasi `order.awaiting_payment` untuk satu pesanan baru secara terarah.
 * Memverifikasi ulang status terbaru di database agar pesanan yang langsung lunas dengan Saldo
 * penuh tidak dikirimi pengingat tagihan ganda.
 */
export async function dispatchOrderCreatedWhatsAppNow(
  orderId: string,
): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  if (process.env.VITEST || !orderId) return { ok: true, skipped: true, reason: "vitest_or_empty" };

  const config = await loadWaGatewayConfig();
  if (!config || !config.enabled || !config.send_on_order_awaiting_payment) {
    return { ok: true, skipped: true, reason: "disabled" };
  }

  const order = await loadOrderWithItems(orderId);
  if (!order || order.status !== "awaiting_payment") {
    return { ok: true, skipped: true, reason: "not_awaiting_payment" };
  }

  const sessionId = await resolveReadySessionId(config);
  if (!sessionId) {
    return { ok: true, skipped: true, reason: "session_not_ready" };
  }

  return claimAndSendOrderEvent({
    order,
    event: "order.awaiting_payment",
    sessionId,
    config,
  });
}

/**
 * Kirim notifikasi `order.cancelled` seketika saat pembeli membatalkan pesanan supaya
 * respons WhatsApp terasa langsung dan interaktif.
 */
export async function dispatchOrderCancelledWhatsAppNow(
  orderId: string,
): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  if (process.env.VITEST || !orderId) return { ok: true, skipped: true, reason: "vitest_or_empty" };

  const config = await loadWaGatewayConfig();
  if (!config || !config.enabled || !config.send_on_order_cancelled) {
    return { ok: true, skipped: true, reason: "disabled" };
  }

  const order = await loadOrderWithItems(orderId);
  if (!order || order.status !== "cancelled") {
    return { ok: true, skipped: true, reason: "not_cancelled" };
  }

  const sessionId = await resolveReadySessionId(config);
  if (!sessionId) {
    return { ok: true, skipped: true, reason: "session_not_ready" };
  }

  return claimAndSendOrderEvent({
    order,
    event: "order.cancelled",
    sessionId,
    config,
  });
}

/**
 * Jadwalkan pengiriman WhatsApp `order.awaiting_payment` secara non-blocking setelah jeda singkat
 * (`2.8 detik`) supaya alur checkout "Bayar Pakai Saldo" instan sempat menyelesaikan pelunasan
 * atau pemotongan saldo parsial sebelum pesan tagihan dirakit.
 */
export function scheduleOrderCreatedWhatsApp(
  orderId: string | null | undefined,
  delayMs = ORDER_CREATED_GRACE_MS,
): void {
  if (process.env.VITEST || !orderId) return;
  const timer = setTimeout(() => {
    void dispatchOrderCreatedWhatsAppNow(orderId).catch(() => {});
  }, Math.max(0, delayMs));
  if (typeof timer === "object" && timer !== null && "unref" in timer && typeof timer.unref === "function") {
    timer.unref();
  }
}

/**
 * Pindai dan kirim seluruh 10 event WhatsApp yang siap dalam jendela aktif.
 * Aman dipanggil berkali-kali dari hook pembuatan order, pembayaran, fulfillment, dan cron.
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

  // --- 1. Pesanan Dibuat / Menunggu Pembayaran (`order.awaiting_payment` -> Pembeli) ---
  if (config.send_on_order_awaiting_payment) {
    const maxCreatedIso = new Date(Date.now() - CRON_AWAITING_MIN_AGE_MS).toISOString();
    const nowIso = new Date().toISOString();
    const { data: awaitingOrders } = await supabaseAdmin
      .from("orders")
      .select(ORDER_SELECT_COLUMNS)
      .eq("status", "awaiting_payment")
      .gte("created_at", cutoffIso)
      .lte("created_at", maxCreatedIso)
      .or(`expired_at.is.null,expired_at.gt.${nowIso}`)
      .order("created_at", { ascending: false })
      .limit(limit);

    for (const order of (awaitingOrders ?? []) as unknown as OrderLookupRow[]) {
      const res = await claimAndSendOrderEvent({
        order,
        event: "order.awaiting_payment",
        sessionId,
        config,
      });
      mergeSummary(summary, res);
    }
  }

  // --- 1b. Pesanan Dibatalkan (`order.cancelled` -> Pembeli) ---
  if (config.send_on_order_cancelled) {
    const { data: cancelledOrders } = await supabaseAdmin
      .from("orders")
      .select(ORDER_SELECT_COLUMNS)
      .eq("status", "cancelled")
      .not("cancelled_at", "is", null)
      .gte("cancelled_at", cutoffIso)
      .order("cancelled_at", { ascending: false })
      .limit(limit);

    for (const order of (cancelledOrders ?? []) as unknown as OrderLookupRow[]) {
      const res = await claimAndSendOrderEvent({
        order,
        event: "order.cancelled",
        sessionId,
        config,
      });
      mergeSummary(summary, res);
    }
  }

  // --- 2. Pembayaran Lunas (`order.paid` -> Pembeli) & Pesanan Baru (`seller.new_order` -> Seller) ---
  if (config.send_on_order_paid || config.send_on_seller_new_order) {
    const { data: paidOrders } = await supabaseAdmin
      .from("orders")
      .select(ORDER_SELECT_COLUMNS)
      .in("status", ["paid", "completed", "academic_review", "waiting_assignment", "in_progress"])
      .not("paid_at", "is", null)
      .gte("paid_at", cutoffIso)
      .order("paid_at", { ascending: false })
      .limit(limit);

    const paidRows = (paidOrders ?? []) as unknown as OrderLookupRow[];
    const storeMap = config.send_on_seller_new_order
      ? await loadStoresMap(
          paidRows.flatMap((o) =>
            (o.order_items ?? [])
              .map((it) => it.store_id)
              .filter((sid): sid is string => Boolean(sid)),
          ),
        )
      : new Map<string, StoreOwnerRow>();

    for (const order of paidRows) {
      if (config.send_on_order_paid) {
        const res = await claimAndSendOrderEvent({
          order,
          event: "order.paid",
          sessionId,
          config,
        });
        mergeSummary(summary, res);
      }

      if (config.send_on_seller_new_order) {
        const sellerOwnerIds = Array.from(
          new Set(
            (order.order_items ?? [])
              .map((it) => (it.store_id ? storeMap.get(it.store_id)?.owner_id : null))
              .filter((oid): oid is string => Boolean(oid) && oid !== order.user_id),
          ),
        );
        for (const sellerOwnerId of sellerOwnerIds) {
          const res = await claimAndSendOrderEvent({
            order,
            recipientId: sellerOwnerId,
            event: "seller.new_order",
            sessionId,
            config,
          });
          mergeSummary(summary, res);
        }
      }
    }
  }

  // --- 3. Produk Digital Siap (`digital.ready` -> Pembeli) ---
  if (config.send_on_digital_ready) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: readyReceipts } = await (supabaseAdmin as any)
      .from("digital_order_receipts")
      .select(`order_id, ready_at, orders!inner(${ORDER_SELECT_COLUMNS})`)
      .not("ready_at", "is", null)
      .gte("ready_at", cutoffIso)
      .order("ready_at", { ascending: false })
      .limit(limit);

    for (const row of (readyReceipts ?? []) as unknown as Array<{ orders: OrderLookupRow }>) {
      if (!row.orders) continue;
      const res = await claimAndSendOrderEvent({
        order: row.orders,
        event: "digital.ready",
        sessionId,
        config,
      });
      mergeSummary(summary, res);
    }
  }

  // --- 4. Hasil Jasa Dikirim (`service.delivered` -> Pembeli, mendukung versi revisi v2+) ---
  if (config.send_on_service_delivered) {
    const { data: svcRows } = await supabaseAdmin
      .from("marketplace_service_orders")
      .select(
        `order_id, work_state, latest_delivery_id, updated_at, orders!inner(${ORDER_SELECT_COLUMNS})`,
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
      const res = await claimAndSendOrderEvent({
        order: row.orders,
        event: "service.delivered",
        sessionId,
        config,
        entityIdOverride: row.latest_delivery_id ?? undefined,
      });
      mergeSummary(summary, res);
    }
  }

  // --- 5. Permintaan Revisi Jasa (`service.revision_requested` -> Seller Toko) ---
  if (config.send_on_service_revision) {
    const { data: revRows } = await supabaseAdmin
      .from("marketplace_service_orders")
      .select(
        `order_id, store_id, work_state, latest_delivery_id, revision_used, revision_limit, due_at, updated_at, orders!inner(${ORDER_SELECT_COLUMNS})`,
      )
      .eq("work_state", "revision_requested")
      .not("latest_delivery_id", "is", null)
      .gte("updated_at", cutoffIso)
      .order("updated_at", { ascending: false })
      .limit(limit);

    const typedRevRows = (revRows ?? []) as unknown as Array<{
      store_id: string;
      latest_delivery_id: string | null;
      revision_used: number | null;
      revision_limit: number | null;
      due_at: string | null;
      orders: OrderLookupRow;
    }>;

    const revStoreMap = await loadStoresMap(typedRevRows.map((r) => r.store_id));
    for (const row of typedRevRows) {
      if (!row.orders) continue;
      const sellerOwnerId = revStoreMap.get(row.store_id)?.owner_id;
      if (!sellerOwnerId || sellerOwnerId === row.orders.user_id) continue;
      const res = await claimAndSendOrderEvent({
        order: row.orders,
        recipientId: sellerOwnerId,
        event: "service.revision_requested",
        sessionId,
        config,
        entityIdOverride: row.latest_delivery_id ?? undefined,
        revisionContext: {
          revisionUsed: row.revision_used,
          revisionLimit: row.revision_limit,
          dueAt: row.due_at,
        },
      });
      mergeSummary(summary, res);
    }
  }

  // --- 6. Transaksi Selesai & Dana Rekber Cair (`order.completed` -> Seller Toko) ---
  if (config.send_on_order_completed) {
    const { data: completedOrders } = await supabaseAdmin
      .from("orders")
      .select(ORDER_SELECT_COLUMNS)
      .eq("status", "completed")
      .not("completed_at", "is", null)
      .gte("completed_at", cutoffIso)
      .order("completed_at", { ascending: false })
      .limit(limit);

    const compRows = (completedOrders ?? []) as unknown as OrderLookupRow[];
    const compStoreMap = await loadStoresMap(
      compRows.flatMap((o) =>
        (o.order_items ?? [])
          .map((it) => it.store_id)
          .filter((sid): sid is string => Boolean(sid)),
      ),
    );

    for (const order of compRows) {
      const sellerOwnerIds = Array.from(
        new Set(
          (order.order_items ?? [])
            .map((it) => {
              if (!it.store_id) return null;
              const st = compStoreMap.get(it.store_id);
              if (!st || st.is_platform) return null;
              return st.owner_id;
            })
            .filter((oid): oid is string => Boolean(oid) && oid !== order.user_id),
        ),
      );
      for (const sellerOwnerId of sellerOwnerIds) {
        const res = await claimAndSendOrderEvent({
          order,
          recipientId: sellerOwnerId,
          event: "order.completed",
          sessionId,
          config,
        });
        mergeSummary(summary, res);
      }
    }
  }

  // --- 7. Isi Saldo Ebrystore Berhasil (`topup.paid` -> Pembeli) ---
  if (config.send_on_topup_paid) {
    const { data: topups } = await supabaseAdmin
      .from("credit_topups")
      .select("id, topup_number, user_id, amount, status, provider, paid_at")
      .eq("status", "paid")
      .not("paid_at", "is", null)
      .gte("paid_at", cutoffIso)
      .order("paid_at", { ascending: false })
      .limit(limit);

    for (const topup of (topups ?? []) as unknown as TopupLookupRow[]) {
      const res = await claimAndSendEntityEvent({
        recipientId: topup.user_id,
        event: "topup.paid",
        entityType: "credit_topup",
        entityId: topup.id,
        referenceNumber: topup.topup_number,
        sessionId,
        buildMessage: (recipient) => buildTopupWhatsAppMessage(topup, recipient, config),
      });
      mergeSummary(summary, res);
    }
  }

  // --- 8. Penawaran Harga Pre-Order Custom (`po.quoted` -> Pembeli) ---
  if (config.send_on_po_quoted) {
    const { data: pos } = await supabaseAdmin
      .from("custom_orders")
      .select(
        "id, request_number, user_id, title, status, quoted_total, dp_percent, dp_amount, quoted_at",
      )
      .eq("status", "quoted")
      .not("quoted_at", "is", null)
      .not("quoted_total", "is", null)
      .gte("quoted_at", cutoffIso)
      .order("quoted_at", { ascending: false })
      .limit(limit);

    for (const po of (pos ?? []) as unknown as CustomOrderLookupRow[]) {
      const res = await claimAndSendEntityEvent({
        recipientId: po.user_id,
        event: "po.quoted",
        entityType: "custom_order",
        entityId: po.id,
        referenceNumber: po.request_number,
        sessionId,
        buildMessage: (recipient) => buildPoQuotedWhatsAppMessage(po, recipient, config),
      });
      mergeSummary(summary, res);
    }
  }

  // --- 9. Pengembalian Dana Selesai (`refund.completed` -> Pembeli) ---
  if (config.send_on_refund_completed) {
    const { data: refunds } = await supabaseAdmin
      .from("refunds")
      .select(
        "id, refund_number, order_id, customer_id, amount, status, processed_at, orders(order_number)",
      )
      .eq("status", "completed")
      .not("processed_at", "is", null)
      .gte("processed_at", cutoffIso)
      .order("processed_at", { ascending: false })
      .limit(limit);

    for (const refund of (refunds ?? []) as unknown as RefundLookupRow[]) {
      const res = await claimAndSendEntityEvent({
        recipientId: refund.customer_id,
        event: "refund.completed",
        entityType: "refund",
        entityId: refund.id,
        referenceNumber: refund.refund_number,
        sessionId,
        buildMessage: (recipient) => buildRefundCompletedWhatsAppMessage(refund, recipient, config),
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

async function rebuildMessageForLogRow(params: {
  event: WaDispatchEvent;
  entityType: string | null;
  entityId: string;
  recipient: ProfileLookupRow;
  config: WaGatewayConfigDTO;
}): Promise<BuiltWaMessage | null> {
  const { event, entityType, entityId, recipient, config } = params;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  if (event === "topup.paid" || entityType === "credit_topup") {
    const { data: topup } = await supabaseAdmin
      .from("credit_topups")
      .select("id, topup_number, user_id, amount, status, provider, paid_at")
      .eq("id", entityId)
      .maybeSingle();
    if (!topup) return null;
    return buildTopupWhatsAppMessage(topup as unknown as TopupLookupRow, recipient, config);
  }

  if (event === "po.quoted" || entityType === "custom_order") {
    const { data: po } = await supabaseAdmin
      .from("custom_orders")
      .select(
        "id, request_number, user_id, title, status, quoted_total, dp_percent, dp_amount, quoted_at",
      )
      .eq("id", entityId)
      .maybeSingle();
    if (!po) return null;
    return buildPoQuotedWhatsAppMessage(po as unknown as CustomOrderLookupRow, recipient, config);
  }

  if (event === "refund.completed" || entityType === "refund") {
    const { data: refund } = await supabaseAdmin
      .from("refunds")
      .select(
        "id, refund_number, order_id, customer_id, amount, status, processed_at, orders(order_number)",
      )
      .eq("id", entityId)
      .maybeSingle();
    if (!refund) return null;
    return buildRefundCompletedWhatsAppMessage(
      refund as unknown as RefundLookupRow,
      recipient,
      config,
    );
  }

  const order =
    event === "service.delivered" || event === "service.revision_requested"
      ? await loadOrderForDeliveryOrOrderId(entityId)
      : await loadOrderWithItems(entityId);
  if (!order) return null;

  return buildOrderWhatsAppMessage({
    order,
    recipient,
    event,
    config,
    entityId,
  });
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
    .select("id, recipient_id, entity_type, entity_id, event, attempts")
    .eq("id", logId)
    .maybeSingle();

  if (!row) return { ok: false, error: "Log pengiriman tidak ditemukan." };

  const recipient = await loadRecipientProfile(String(row.recipient_id));
  const digits = normalizeWhatsAppDigits(recipient?.phone);
  if (!recipient || !digits) {
    await sb
      .from("wa_dispatch_log")
      .update({ status: "skipped", error: "no_phone_in_profile" })
      .eq("id", logId);
    return {
      ok: false,
      error: "Penerima belum mengisi Nomor WhatsApp yang valid di profilnya.",
    };
  }

  const built = await rebuildMessageForLogRow({
    event: row.event as WaDispatchEvent,
    entityType: (row.entity_type as string | null) ?? "order",
    entityId: String(row.entity_id),
    recipient,
    config,
  });

  if (!built) {
    return { ok: false, error: "Data transaksi terkait tidak ditemukan." };
  }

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
    image: built.image,
  });

  if (!result.ok) return { ok: false, error: result.reason ?? "Gagal mengirim pesan WhatsApp." };
  if (result.skipped) return { ok: true, skipped: true, error: result.reason };
  return { ok: true, messageId: result.messageId };
}
