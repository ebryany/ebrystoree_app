import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { enforceRateLimit } from "./rate-limit.server";
import { safeExternalHref } from "./utils";

function sanitizeProviderPayUrl(raw: string | null | undefined): string {
  const safe = safeExternalHref(raw);
  if (!safe) return "";
  if (process.env.NODE_ENV === "production" && !safe.startsWith("https://")) return "";
  return safe;
}

type Ctx = { supabase: any; userId: string };

const PAYABLE = ["waiting_payment", "pending", "rejected"];

type StoredQris = {
  providerPaymentId: string;
  payUrl: string;
  amount: number;
  fee: number;
  total: number;
  expectedAmount?: number;
  expiredAt: string;
  qrString?: string;
};

/** Membuat / mengambil pembayaran QRIS (SumoPod) untuk sebuah pembayaran. */
export const startQrisPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ paymentId: z.string().uuid(), refresh: z.boolean().optional() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const limited = await enforceRateLimit(context.userId, "qris.create");
    if (limited) return { ok: false as const, error: limited.error };
    const sumopod = await import("./sumopod.server");
    const cfg = sumopod.sumopodConfig();
    if (!cfg)
      return {
        ok: false as const,
        error: "Pembayaran QRIS belum dikonfigurasi. Gunakan transfer manual.",
      };
    const { loadPaymentMethods } = await import("./transaction.server");
    if (!(await loadPaymentMethods()).qris) {
      return {
        ok: false as const,
        unavailable: true,
        error: "Pembayaran QRIS sedang tidak aktif.",
      };
    }

    const { data: payment, error } = await (context as Ctx).supabase
      .from("payments")
      .select(
        "id, payment_number, status, provider, method, expected_amount, expired_at, qr_reference, payment_url, external_transaction_id, order_id",
      )
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();

    if (error || !payment) return { ok: false as const, error: "Pembayaran tidak ditemukan." };
    if (payment.status === "paid")
      return { ok: false as const, error: "Pembayaran ini sudah lunas." };
    if (!PAYABLE.includes(payment.status))
      return { ok: false as const, error: "Status pembayaran tidak mengizinkan QRIS." };

    const { data: order } = await (context as Ctx).supabase
      .from("orders")
      .select("status, expired_at")
      .eq("id", payment.order_id)
      .maybeSingle();
    if (order?.status !== "awaiting_payment") {
      return { ok: false as const, error: "Pesanan tidak lagi menunggu pembayaran." };
    }

    const amount = Number(payment.expected_amount);
    if (!Number.isSafeInteger(amount) || amount < 1) {
      return { ok: false as const, error: "Nominal tagihan tidak valid." };
    }

    const deadlineIso = payment.expired_at ?? order.expired_at;
    const deadlineMs = deadlineIso ? new Date(deadlineIso).getTime() : null;
    if (deadlineMs !== null && deadlineMs <= Date.now() + 60_000) {
      return { ok: false as const, error: "Batas waktu pembayaran sudah lewat." };
    }

    const existing = parseQr(payment.qr_reference);
    const cachedAmount = existing?.expectedAmount ?? existing?.total;
    if (
      !data.refresh &&
      payment.status !== "rejected" &&
      existing?.qrString &&
      cachedAmount === amount &&
      new Date(existing.expiredAt).getTime() > Date.now() + 60_000
    ) {
      return { ok: true as const, qris: existing, payUrl: existing.payUrl };
    }

    // order_id provider harus unik setiap kali dibuat ulang.
    const orderRef =
      data.refresh || existing
        ? `${payment.payment_number}-${Date.now().toString(36)}`
        : payment.payment_number;

    const created = await sumopod.createQrisPayment(cfg, orderRef, amount);
    if (!created)
      return { ok: false as const, error: "Gagal membuat QRIS. Coba lagi sebentar lagi." };

    const safePayUrl = sanitizeProviderPayUrl(created.paymentLinkUrl);
    const qr = safePayUrl ? await sumopod.fetchQrPayload(safePayUrl) : null;

    const { readNumberSetting } = await import("./website-settings.server");
    const expiryMinutes = Math.max(5, await readNumberSetting("qris_expiry_minutes"));
    const total = created.amount || amount;
    const qris: StoredQris = {
      providerPaymentId: created.paymentId,
      payUrl: safePayUrl,
      amount: created.netAmount || amount,
      fee: created.fee,
      total,
      expectedAmount: amount,
      expiredAt:
        qr?.expiresAt ??
        created.expiresAt ??
        new Date(Date.now() + expiryMinutes * 60_000).toISOString(),
      ...(qr?.qrString ? { qrString: qr.qrString } : {}),
    };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("payments")
      .update({
        ...(payment.status === "rejected" ? { status: "waiting_payment" } : {}),
        provider: "sumopod",
        method: "qris",
        qr_reference: JSON.stringify(qris),
        payment_url: qris.payUrl,
        external_transaction_id: created.paymentId,
      })
      .eq("id", payment.id)
      .eq("status", payment.status)
      .eq("provider", payment.provider)
      .eq("method", payment.method)
      .eq("expected_amount", payment.expected_amount)
      .select("id")
      .maybeSingle();
    if (updateError || !updated) {
      return {
        ok: false as const,
        error: "Status pembayaran berubah. Muat ulang pesanan sebelum melanjutkan.",
      };
    }

    if (payment.provider && payment.provider !== "sumopod") {
      void import("./payment-reconciliation.server")
        .then(({ cancelActiveGatewayQrForPayment }) =>
          cancelActiveGatewayQrForPayment(payment, "switched to sumopod"),
        )
        .catch(() => { });
    }

    return { ok: true as const, qris, payUrl: qris.payUrl };
  });

/** Mengecek status ke provider; melunasi bila sudah dibayar. */
export const checkQrisPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ paymentId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const sumopod = await import("./sumopod.server");
    const cfg = sumopod.sumopodConfig();
    if (!cfg) return { ok: false as const, error: "Pembayaran QRIS belum dikonfigurasi." };

    const limited = await enforceRateLimit(context.userId, "qris.check");
    if (limited) return { ok: true as const, status: "pending" as const };

    const { data: payment } = await (context as Ctx).supabase
      .from("payments")
      .select(
        "id, payment_number, status, provider, expected_amount, qr_reference, external_transaction_id",
      )
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();

    if (!payment) return { ok: false as const, error: "Pembayaran tidak ditemukan." };
    if (payment.status === "paid") return { ok: true as const, status: "paid" as const };
    if (payment.provider !== "sumopod") {
      return { ok: true as const, status: "pending" as const };
    }

    const stored = parseQr(payment.qr_reference);
    const providerId =
      stored?.providerPaymentId ?? (payment.external_transaction_id as string | null);
    if (!providerId) return { ok: true as const, status: "pending" as const };

    const detail = await sumopod.getPaymentStatus(cfg, providerId);
    if (!detail) {
      const { data: fresh } = await (context as Ctx).supabase
        .from("payments")
        .select("status")
        .eq("id", payment.id)
        .maybeSingle();
      if (fresh?.status === "paid") return { ok: true as const, status: "paid" as const };
      return { ok: true as const, status: "pending" as const };
    }
    if (!["completed", "paid", "success", "settled"].includes(detail.status.toLowerCase())) {
      return { ok: true as const, status: detail.status };
    }

    const expected = Number(payment.expected_amount);
    const reported = Number(detail.amount);
    if (Number.isFinite(reported) && reported > 0 && reported < expected) {
      return {
        ok: true as const,
        status: "failed" as const,
        message: "Nominal pembayaran kurang dari tagihan. Hubungi tim Ebrystore.",
      };
    }

    const paidAmount = Number.isFinite(reported) && reported > 0 ? Math.trunc(reported) : expected;
    const settled = await sumopod.settleSumopodPayment(payment.id, providerId, paidAmount);
    if (!settled.ok) {
      if (
        settled.error.includes("ORDER_NOT_PAYABLE") ||
        settled.error.includes("INVALID_STATE")
      ) {
        const { createLatePaymentReconciliationTask } = await import(
          "./payment-reconciliation.server"
        );
        await createLatePaymentReconciliationTask({
          sourceType: "payment",
          sourceId: payment.id,
          referenceNumber: payment.payment_number,
          provider: "sumopod",
          amount: paidAmount,
          reason: settled.error,
          providerRef: providerId,
        });
      }
      return {
        ok: false as const,
        error: "Pembayaran terdeteksi, namun gagal diproses. Hubungi admin.",
      };
    }
    const already = (settled.result as { already_settled?: boolean } | null)?.already_settled === true;
    if (!already) {
      const { runPostOrderSettlementHooks } = await import("./payment-reconciliation.server");
      await runPostOrderSettlementHooks({ paymentId: payment.id });
    }
    return { ok: true as const, status: "paid" as const };
  });

/* ShopeePay (API resmi) */

const SHOPEEPAY_OFF = "ShopeePay QRIS belum aktif. Gunakan metode pembayaran lain.";
const SHOPEEPAY_PAYABLE = ["waiting_payment", "pending", "rejected"];

/**
 * Membuat / mengambil Dynamic QR ShopeePay. Status awal tetap pending: pembayaran
 * hanya lunas lewat verifikasi server-to-server (verifyAndSettle).
 */
export const startShopeepayPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ paymentId: z.string().uuid(), refresh: z.boolean().optional() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const sp = await import("./shopeepay.server");
    const cfg = sp.shopeepayConfig();
    if (!cfg) return { ok: false as const, unavailable: true, error: SHOPEEPAY_OFF };
    const { loadPaymentMethods } = await import("./transaction.server");
    if (!(await loadPaymentMethods()).shopeepay) {
      return { ok: false as const, unavailable: true, error: SHOPEEPAY_OFF };
    }
    const limited = await enforceRateLimit(context.userId, "qris.create");
    if (limited) return { ok: false as const, error: limited.error };

    const { data: payment, error } = await (context as Ctx).supabase
      .from("payments")
      .select(
        "id, payment_number, status, provider, method, expected_amount, expired_at, qr_reference, external_transaction_id, order_id",
      )
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();
    if (error || !payment) return { ok: false as const, error: "Pembayaran tidak ditemukan." };
    if (payment.status === "paid")
      return { ok: false as const, error: "Pembayaran ini sudah lunas." };
    // Hanya status yang dapat dilunasi settle_gateway_payment; QR untuk status lain
    // berisiko dana masuk tanpa bisa dilunasi.
    if (!SHOPEEPAY_PAYABLE.includes(payment.status)) {
      return { ok: false as const, error: "Status pembayaran tidak mengizinkan QRIS." };
    }

    const { data: order } = await (context as Ctx).supabase
      .from("orders")
      .select("status")
      .eq("id", payment.order_id)
      .maybeSingle();
    if (order?.status !== "awaiting_payment") {
      return { ok: false as const, error: "Pesanan tidak lagi menunggu pembayaran." };
    }

    const amount = Number(payment.expected_amount);
    if (!Number.isSafeInteger(amount) || amount < 1) {
      return { ok: false as const, error: "Nominal tagihan tidak valid." };
    }
    const paymentDeadline = payment.expired_at ? new Date(payment.expired_at).getTime() : null;
    if (paymentDeadline !== null && paymentDeadline <= Date.now() + 60_000) {
      return { ok: false as const, error: "Batas waktu pembayaran sudah lewat." };
    }

    const existing = sp.parseStoredQr(payment.qr_reference);
    if (
      !data.refresh &&
      payment.status !== "rejected" &&
      existing &&
      existing.amount === amount &&
      new Date(existing.expiredAt).getTime() > Date.now() + 60_000
    ) {
      return { ok: true as const, qris: toClientQr(existing) };
    }

    // Kunci idempoten persisten: referensi dicadangkan di payment_events
    // (UNIQUE provider + external_event_id) SEBELUM memanggil provider, sehingga
    // dua permintaan bersamaan tidak pernah menerbitkan referensi yang sama.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count } = await supabaseAdmin
      .from("payment_events")
      .select("id", { count: "exact", head: true })
      .eq("provider", "shopeepay")
      .eq("payment_id", payment.id)
      .eq("event_type", "qr.issued");
    const attempt = count ?? 0;
    if (attempt >= 20)
      return {
        ok: false as const,
        error: "Terlalu banyak QRIS dibuat untuk tagihan ini. Hubungi admin.",
      };
    const ref = sp.buildPartnerReference(payment.payment_number, attempt);
    const reserved = await sp.recordShopeepayEvent({
      eventId: sp.issuedEventId(ref),
      paymentId: payment.id,
      eventType: "qr.issued",
      signatureValid: true,
      payloadHash: null,
      status: "received",
      details: {
        amount,
        currency: "IDR",
        paymentStatus: "pending",
        metadata: { partnerReferenceNo: ref },
      },
    });
    if (reserved !== "inserted") {
      return { ok: false as const, error: "QRIS sedang dibuat. Tunggu sebentar lalu muat ulang." };
    }

    const validMs = cfg.validitySeconds * 1000;
    const validUntil = new Date(
      Math.min(Date.now() + validMs, paymentDeadline ?? Number.POSITIVE_INFINITY),
    );
    const created = await sp.createDynamicQr(cfg, { partnerReferenceNo: ref, amount, validUntil });
    if (!created) {
      await markIssued(supabaseAdmin, ref, "failed", "generate failed");
      return {
        ok: false as const,
        error: "Gagal membuat QRIS ShopeePay. Coba lagi sebentar lagi.",
      };
    }

    const references = [...new Set([...(existing?.references ?? []), ref])];
    const stored: import("./shopeepay.server").ShopeepayStoredQr = {
      provider: "shopeepay",
      partnerReferenceNo: ref,
      references,
      qrString: created.qrContent,
      amount,
      fee: 0,
      total: amount,
      expiredAt: validUntil.toISOString(),
      payUrl: sanitizeProviderPayUrl(created.qrUrl),
    };

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("payments")
      .update({
        ...(payment.status === "rejected" ? { status: "waiting_payment" } : {}),
        provider: "shopeepay",
        method: "qris",
        qr_reference: JSON.stringify(stored),
        payment_url: stored.payUrl || null,
      })
      .eq("id", payment.id)
      .eq("status", payment.status)
      .eq("provider", payment.provider)
      .eq("method", payment.method)
      .eq("expected_amount", payment.expected_amount)
      .select("id")
      .maybeSingle();
    if (updateError || !updated) {
      // QR sudah terbit tetapi tagihan berubah: batalkan QR agar tidak bisa dibayar.
      await sp.invalidateQr(cfg, ref, "payment changed");
      await markIssued(supabaseAdmin, ref, "rejected", "payment changed before store");
      return {
        ok: false as const,
        error: "Status pembayaran berubah. Muat ulang pesanan sebelum melanjutkan.",
      };
    }
    await markIssued(supabaseAdmin, ref, "processed", null);

    // QR sebelumnya dibatalkan; bila tetap terbayar, rekonsiliasi masih memeriksanya.
    if (existing && existing.partnerReferenceNo !== ref) {
      await sp.invalidateQr(cfg, existing.partnerReferenceNo, "regenerated");
    } else if (payment.provider && payment.provider !== "shopeepay") {
      const { cancelActiveGatewayQrForPayment } = await import("./payment-reconciliation.server");
      await cancelActiveGatewayQrForPayment(payment, "switched to shopeepay");
    }
    return { ok: true as const, qris: toClientQr(stored) };
  });

/** Cek status ShopeePay ke server ShopeePay (bukan dari klien), lalu lunasi bila valid. */
export const checkShopeepayPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ paymentId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: payment } = await (context as Ctx).supabase
      .from("payments")
      .select("id, payment_number, status, expected_amount, qr_reference")
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();
    if (!payment) return { ok: false as const, error: "Pembayaran tidak ditemukan." };
    if (payment.status === "paid") return { ok: true as const, status: "paid" as const };

    const sp = await import("./shopeepay.server");
    const cfg = sp.shopeepayConfig();
    if (!cfg) return { ok: true as const, status: "unavailable" as const };

    const limited = await enforceRateLimit(context.userId, "qris.check");
    if (limited) return { ok: true as const, status: "pending" as const };

    const outcome = await sp.verifyAndSettle(cfg, payment);
    const stored = sp.parseStoredQr(payment.qr_reference);
    const state = sp.buyerStateFor(outcome, stored?.expiredAt ?? null);
    if (state === "failed") {
      return {
        ok: true as const,
        status: state,
        message:
          "Pembayaran terdeteksi tetapi tidak sesuai tagihan. Tim Ebrystore akan memeriksanya.",
      };
    }
    return { ok: true as const, status: state };
  });

/** Mengembalikan metode tagihan dari QRIS ke transfer manual DANA sebelum lunas. */
export const switchPaymentToManual = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ paymentId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const limited = await enforceRateLimit(context.userId, "qris.create");
    if (limited) return { ok: false as const, error: limited.error };

    const { data: payment } = await (context as Ctx).supabase
      .from("payments")
      .select("id, provider, qr_reference, external_transaction_id")
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();

    const { rpcErrorMessage } = await import("./transaction.server");
    const { error } = await (context as Ctx).supabase.rpc("switch_payment_to_manual", {
      _payment_id: data.paymentId,
    });
    if (error) return { ok: false as const, error: rpcErrorMessage(error.message) };

    if (payment?.provider && payment.provider !== "manual") {
      const { cancelActiveGatewayQrForPayment } = await import("./payment-reconciliation.server");
      await cancelActiveGatewayQrForPayment(payment, "switched to manual");
    }

    return { ok: true as const };
  });

/* SennPayy API v1 */

const SENNPAYY_OFF = "Pembayaran SennPayy belum aktif. Gunakan metode pembayaran lain.";

/**
 * Membuat / mengambil invoice QRIS SennPayy untuk sebuah pembayaran pesanan.
 * Referensi dicadangkan di `payment_events` sebelum memanggil API SennPayy, dan
 * update `payments` memakai Optimistic CAS; jika konflik, invoice baru langsung dibatalkan.
 */
export const startSennpayyPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ paymentId: z.string().uuid(), refresh: z.boolean().optional() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { loadPaymentMethods } = await import("./transaction.server");
    const sp = await import("./sennpayy.server");
    const [methods, cfg] = await Promise.all([loadPaymentMethods(), sp.loadSennpayyConfig()]);
    if (!cfg || !methods.sennpayy) {
      return { ok: false as const, unavailable: true, error: SENNPAYY_OFF };
    }

    const limited = await enforceRateLimit(context.userId, "qris.create");
    if (limited) return { ok: false as const, error: limited.error };

    const { data: payment, error } = await (context as Ctx).supabase
      .from("payments")
      .select(
        "id, payment_number, status, provider, method, expected_amount, expired_at, qr_reference, external_transaction_id, order_id",
      )
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();
    if (error || !payment) return { ok: false as const, error: "Pembayaran tidak ditemukan." };
    if (payment.status === "paid")
      return { ok: false as const, error: "Pembayaran ini sudah lunas." };
    if (!PAYABLE.includes(payment.status)) {
      return { ok: false as const, error: "Status pembayaran tidak mengizinkan SennPayy." };
    }

    const { data: order } = await (context as Ctx).supabase
      .from("orders")
      .select("order_number, status, expired_at")
      .eq("id", payment.order_id)
      .maybeSingle();
    if (order?.status !== "awaiting_payment") {
      return { ok: false as const, error: "Pesanan tidak lagi menunggu pembayaran." };
    }

    const amount = Number(payment.expected_amount);
    if (
      !Number.isSafeInteger(amount) ||
      amount < sp.SENNPAYY_MIN_AMOUNT ||
      amount > sp.SENNPAYY_MAX_AMOUNT
    ) {
      return {
        ok: false as const,
        error: "Nominal pembayaran SennPayy harus antara Rp1.000 hingga Rp10.000.000.",
      };
    }

    const deadlineIso = payment.expired_at ?? order.expired_at;
    const deadlineMs = deadlineIso ? new Date(deadlineIso).getTime() : null;
    if (deadlineMs !== null && deadlineMs <= Date.now() + 60_000) {
      return { ok: false as const, error: "Batas waktu pembayaran sudah lewat." };
    }

    const existing = sp.parseStoredSennpayy(payment.qr_reference);
    if (
      !data.refresh &&
      payment.status !== "rejected" &&
      existing &&
      existing.amount === amount &&
      new Date(existing.expiredAt).getTime() > Date.now() + 60_000
    ) {
      return { ok: true as const, qris: toClientSennpayy(existing), payUrl: existing.payUrl };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count } = await supabaseAdmin
      .from("payment_events")
      .select("id", { count: "exact", head: true })
      .eq("provider", "sennpayy")
      .eq("payment_id", payment.id)
      .eq("event_type", "invoice.issued");
    const attempt = count ?? 0;
    if (attempt >= 20) {
      return {
        ok: false as const,
        error: "Terlalu banyak invoice dibuat untuk tagihan ini. Hubungi admin.",
      };
    }

    const externalId = sp.buildSennpayyExternalId(payment.payment_number, attempt);
    const reserveId = sp.issuedEventId(externalId);
    const reserved = await sp.recordSennpayyEvent({
      eventId: reserveId,
      paymentId: payment.id,
      eventType: "invoice.issued",
      signatureValid: true,
      payloadHash: null,
      status: "received",
      details: {
        amount,
        currency: "IDR",
        paymentStatus: "waiting_payment",
        metadata: { externalId },
      },
    });
    if (reserved !== "inserted") {
      return {
        ok: false as const,
        error: "Pembayaran sedang disiapkan. Tunggu sebentar lalu muat ulang.",
      };
    }

    const remainingMinutes =
      deadlineMs !== null ? Math.floor((deadlineMs - Date.now()) / 60_000) : cfg.expiryMinutes;
    const expiresInMinutes = sp.clampExpiryMinutes(
      Math.min(cfg.expiryMinutes, Math.max(5, remainingMinutes)),
      cfg.expiryMinutes,
    );

    // Fallback MDR Guard (Anti-Boncos PPOB): bila pesanan TerasPPOB memakai SennPayy
    // (fallback saat ShopeePay QRIS down atau nominal > Rp500rb), bebankan MDR ke pembeli.
    let feeBearerOverride: import("./sennpayy.server").SennpayyFeeBearer | undefined;
    if (cfg.feeBearer !== "customer") {
      try {
        const [{ data: ppobItem }, { readDigiflazzCredentials }] = await Promise.all([
          supabaseAdmin
            .from("order_items")
            .select("id")
            .eq("order_id", order.id)
            .eq("store_name_snapshot", "TerasPPOB")
            .limit(1)
            .maybeSingle(),
          import("./digiflazz-runtime.server"),
        ]);
        if (ppobItem) {
          const dfCreds = await readDigiflazzCredentials();
          if (dfCreds?.fallback_mdr_customer_bearer !== false) {
            feeBearerOverride = "customer";
          }
        }
      } catch {
        // Jangan gagalkan pembuatan invoice bila cek opsional gagal
      }
    }

    const created = await sp.createSennpayyInvoice(cfg, {
      externalId,
      amount,
      title: order.order_number
        ? `Pesanan ${order.order_number}`
        : `Tagihan ${payment.payment_number}`,
      expiresInMinutes,
      feeBearerOverride,
    });
    if (!created.ok) {
      await sp.updateSennpayyEvent(reserveId, { status: "failed", error: created.code });
      return { ok: false as const, error: created.message };
    }

    const inv = created.invoice;
    const prevRefs = existing?.references ?? [];
    const nextRefs = [
      ...prevRefs.filter((r) => r.externalId !== inv.externalId),
      { invoiceId: inv.id, externalId: inv.externalId },
    ];
    const stored: import("./sennpayy.server").SennpayyStoredPayment = {
      provider: "sennpayy",
      invoiceId: inv.id,
      externalId: inv.externalId,
      references: nextRefs,
      sennpayyProvider: inv.provider,
      amount: inv.amount,
      fee: inv.feeBearer === "customer" ? inv.feeAmount : 0,
      feeBearer: inv.feeBearer,
      payableAmount: inv.payableAmount,
      netAmount: inv.netAmount,
      uniqueCode: inv.uniqueCode,
      total: inv.payableAmount,
      payUrl: sanitizeProviderPayUrl(inv.paymentUrl),
      qrImageUrl: sanitizeProviderPayUrl(inv.qrImageUrl) || null,
      expiredAt: inv.providerExpiresAt ?? inv.expiresAt,
      invoiceExpiresAt: inv.expiresAt,
      isSandbox: cfg.mode === "sandbox",
    };

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("payments")
      .update({
        ...(payment.status === "rejected" ? { status: "waiting_payment" } : {}),
        provider: "sennpayy",
        method: "qris",
        qr_reference: JSON.stringify(stored),
        payment_url: stored.payUrl,
        external_transaction_id: inv.id,
      })
      .eq("id", payment.id)
      .eq("status", payment.status)
      .eq("provider", payment.provider)
      .eq("method", payment.method)
      .eq("expected_amount", payment.expected_amount)
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      await sp.cancelSennpayyInvoice(cfg, inv.id).catch(() => { });
      await sp.updateSennpayyEvent(reserveId, {
        status: "rejected",
        error: "payment changed before store",
        providerTransactionId: inv.id,
      });
      return {
        ok: false as const,
        error: "Status pembayaran berubah. Muat ulang pesanan sebelum melanjutkan.",
      };
    }

    await sp.updateSennpayyEvent(reserveId, {
      status: "processed",
      providerTransactionId: inv.id,
      paymentStatus: inv.status,
      metadata: { externalId: inv.externalId, invoiceId: inv.id, sennpayyProvider: inv.provider },
    });

    if (existing && existing.invoiceId !== inv.id) {
      await sp.cancelSennpayyInvoice(cfg, existing.invoiceId).catch(() => { });
    } else if (payment.provider && payment.provider !== "sennpayy") {
      const { cancelActiveGatewayQrForPayment } = await import("./payment-reconciliation.server");
      await cancelActiveGatewayQrForPayment(payment, "switched to sennpayy");
    }

    return { ok: true as const, qris: toClientSennpayy(stored), payUrl: stored.payUrl };
  });

/** Cek status invoice SennPayy ke server SennPayy lalu lunasi bila terverifikasi. */
export const checkSennpayyPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ paymentId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: payment } = await (context as Ctx).supabase
      .from("payments")
      .select("id, payment_number, status, expected_amount, qr_reference, external_transaction_id")
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();
    if (!payment) return { ok: false as const, error: "Pembayaran tidak ditemukan." };
    if (payment.status === "paid") return { ok: true as const, status: "paid" as const };

    const sp = await import("./sennpayy.server");
    const cfg = await sp.loadSennpayyConfig();
    if (!cfg) return { ok: true as const, status: "unavailable" as const };

    const limited = await enforceRateLimit(context.userId, "qris.check");
    if (limited) return { ok: true as const, status: "pending" as const };

    const outcome = await sp.verifyAndSettleSennpayyOrder(cfg, payment);
    if (outcome.status === "failed") {
      return {
        ok: true as const,
        status: "failed" as const,
        message:
          "Pembayaran terdeteksi tetapi tidak sesuai tagihan. Tim Ebrystore akan memeriksanya.",
      };
    }
    if (outcome.status === "error") {
      return { ok: true as const, status: "unavailable" as const };
    }
    return { ok: true as const, status: outcome.status };
  });

/* DigitalPedia H2H QRIS */

const DIGITALPEDIA_OFF = "QRIS DigitalPedia belum aktif. Gunakan metode pembayaran lain.";

/** Membuat / mengambil invoice QRIS DigitalPedia H2H untuk pembayaran pesanan. */
export const startDigitalpediaPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ paymentId: z.string().uuid(), refresh: z.boolean().optional() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const dp = await import("./digitalpedia.server");
    const { loadPaymentMethods } = await import("./transaction.server");
    const [cfg, methods] = await Promise.all([dp.loadDigitalpediaConfig(), loadPaymentMethods()]);
    if (!cfg || !methods.digitalpedia) {
      return { ok: false as const, unavailable: true, error: DIGITALPEDIA_OFF };
    }

    const limited = await enforceRateLimit(context.userId, "qris.create");
    if (limited) return { ok: false as const, error: limited.error };

    const { data: payment, error } = await (context as Ctx).supabase
      .from("payments")
      .select(
        "id, payment_number, status, provider, method, expected_amount, expired_at, qr_reference, external_transaction_id, order_id",
      )
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();
    if (error || !payment) return { ok: false as const, error: "Pembayaran tidak ditemukan." };
    if (payment.status === "paid")
      return { ok: false as const, error: "Pembayaran ini sudah lunas." };
    if (!PAYABLE.includes(payment.status)) {
      return { ok: false as const, error: "Status pembayaran tidak mengizinkan DigitalPedia." };
    }

    const { data: order } = await (context as Ctx).supabase
      .from("orders")
      .select("order_number, status, expired_at")
      .eq("id", payment.order_id)
      .maybeSingle();
    if (order?.status !== "awaiting_payment") {
      return { ok: false as const, error: "Pesanan tidak lagi menunggu pembayaran." };
    }

    const amount = Number(payment.expected_amount);
    if (
      !Number.isSafeInteger(amount) ||
      amount < dp.DIGITALPEDIA_MIN_AMOUNT ||
      amount > dp.DIGITALPEDIA_MAX_AMOUNT
    ) {
      return {
        ok: false as const,
        error: "Nominal QRIS DigitalPedia harus antara Rp500 hingga Rp1.000.000.",
      };
    }

    const deadlineIso = payment.expired_at ?? order.expired_at;
    const deadlineMs = deadlineIso ? new Date(deadlineIso).getTime() : null;
    if (deadlineMs !== null && deadlineMs <= Date.now() + 60_000) {
      return { ok: false as const, error: "Batas waktu pembayaran sudah lewat." };
    }

    const existing = dp.parseStoredDigitalpedia(payment.qr_reference);
    if (
      !data.refresh &&
      payment.status !== "rejected" &&
      existing &&
      existing.amount === amount &&
      new Date(existing.expiredAt).getTime() > Date.now() + 60_000
    ) {
      return { ok: true as const, qris: toClientDigitalpedia(existing), payUrl: "" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count } = await supabaseAdmin
      .from("payment_events")
      .select("id", { count: "exact", head: true })
      .eq("provider", "digitalpedia")
      .eq("payment_id", payment.id)
      .eq("event_type", "deposit.issued");
    if ((count ?? 0) >= 15) {
      return {
        ok: false as const,
        error: "Terlalu banyak QRIS dibuat untuk tagihan ini. Hubungi admin.",
      };
    }

    const created = await dp.createDigitalpediaDeposit(cfg, amount);
    if (!created.ok) {
      return { ok: false as const, error: created.message };
    }

    const dep = created.deposit;
    const prevRefs = existing?.references ?? [];
    const nextRefs = Array.from(new Set([...prevRefs, dep.id]));
    const stored: import("./digitalpedia.server").DigitalpediaStoredPayment = {
      provider: "digitalpedia",
      depositId: dep.id,
      references: nextRefs,
      amount: dep.amount,
      fee: dep.fee,
      uniqueCode: dep.uniqueCode,
      totalPayment: dep.totalPayment,
      total: dep.totalPayment,
      payUrl: "",
      qrImageUrl: sanitizeProviderPayUrl(dep.qrImageUrl),
      expiredAt: dep.expiredAt,
    };

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("payments")
      .update({
        ...(payment.status === "rejected" ? { status: "waiting_payment" } : {}),
        provider: "digitalpedia",
        method: "qris",
        qr_reference: JSON.stringify(stored),
        payment_url: "",
        external_transaction_id: dep.id,
      })
      .eq("id", payment.id)
      .eq("status", payment.status)
      .eq("provider", payment.provider)
      .eq("method", payment.method)
      .eq("expected_amount", payment.expected_amount)
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      await dp.cancelDigitalpediaDeposit(cfg, dep.id).catch(() => { });
      return {
        ok: false as const,
        error: "Status pembayaran berubah. Muat ulang pesanan sebelum melanjutkan.",
      };
    }

    await dp.recordDigitalpediaEvent({
      eventId: dp.digitalpediaIssuedEventId(dep.id),
      paymentId: payment.id,
      eventType: "deposit.issued",
      status: "processed",
      details: {
        amount: dep.amount,
        currency: "IDR",
        providerTransactionId: dep.id,
        paymentStatus: dep.status,
        metadata: {
          depositId: dep.id,
          fee: dep.fee,
          uniqueCode: dep.uniqueCode,
          totalPayment: dep.totalPayment,
        },
      },
    });

    if (existing?.depositId && existing.depositId !== dep.id) {
      await dp.cancelDigitalpediaDeposit(cfg, existing.depositId).catch(() => { });
    } else if (payment.provider && payment.provider !== "digitalpedia") {
      const { cancelActiveGatewayQrForPayment } = await import("./payment-reconciliation.server");
      await cancelActiveGatewayQrForPayment(payment, "switched to digitalpedia");
    }

    return { ok: true as const, qris: toClientDigitalpedia(stored), payUrl: "" };
  });

/** Cek status deposit DigitalPedia ke server DigitalPedia lalu lunasi bila terverifikasi. */
export const checkDigitalpediaPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ paymentId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: payment } = await (context as Ctx).supabase
      .from("payments")
      .select("id, payment_number, status, expected_amount, qr_reference, external_transaction_id")
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();
    if (!payment) return { ok: false as const, error: "Pembayaran tidak ditemukan." };
    if (payment.status === "paid") return { ok: true as const, status: "paid" as const };

    const dp = await import("./digitalpedia.server");
    const cfg = await dp.loadDigitalpediaConfig();
    if (!cfg) return { ok: true as const, status: "unavailable" as const };

    const limited = await enforceRateLimit(context.userId, "qris.check");
    if (limited) return { ok: true as const, status: "pending" as const };

    const outcome = await dp.verifyAndSettleDigitalpediaOrder(cfg, payment);
    if (outcome.status === "failed") {
      return {
        ok: true as const,
        status: "failed" as const,
        message:
          "Pembayaran terdeteksi tetapi tidak sesuai tagihan. Tim Ebrystore akan memeriksanya.",
      };
    }
    if (outcome.status === "error") {
      return { ok: true as const, status: "unavailable" as const };
    }
    return {
      ok: true as const,
      status: outcome.status,
      ...(outcome.cooldownSecondsLeft
        ? {
          cooldownSecondsLeft: outcome.cooldownSecondsLeft,
          message: `Pengecekan status DigitalPedia tersedia tiap 30 detik. Tunggu ${outcome.cooldownSecondsLeft} detik lagi.`,
        }
        : {}),
    };
  });

const SHOPEEPAY_QRIS_OFF =
  "Pembayaran ShopeePay QRIS (0% fee) sedang tidak tersedia. Sistem mengalihkan ke metode QRIS lain.";

/** Membuat / mengambil QRIS Dinamis ShopeePay Mutasi (0% MDR UMI <= Rp500.000) dengan kode unik anti-kolisi. */
export const startShopeepayQrisPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ paymentId: z.string().uuid(), refresh: z.boolean().optional() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const sq = await import("./shopeepay-qris.server");
    const { loadPaymentMethods } = await import("./transaction.server");
    const { isGatewayDegraded } = await import("./payment-gateway-health.server");
    const [cfg, methods] = await Promise.all([sq.loadShopeepayQrisConfig(), loadPaymentMethods()]);
    if (!cfg || !methods.shopeepayQris) {
      return { ok: false as const, unavailable: true, shouldFailover: true, error: SHOPEEPAY_QRIS_OFF };
    }
    if (isGatewayDegraded("shopeepay_qris")) {
      return {
        ok: false as const,
        unavailable: true,
        shouldFailover: true,
        error: SHOPEEPAY_QRIS_OFF,
      };
    }

    const limited = await enforceRateLimit(context.userId, "qris.create");
    if (limited) return { ok: false as const, error: limited.error };

    const { data: payment, error } = await (context as Ctx).supabase
      .from("payments")
      .select(
        "id, payment_number, status, provider, method, expected_amount, expired_at, qr_reference, external_transaction_id, order_id",
      )
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();
    if (error || !payment) return { ok: false as const, error: "Pembayaran tidak ditemukan." };
    if (payment.status === "paid")
      return { ok: false as const, error: "Pembayaran ini sudah lunas." };
    if (!PAYABLE.includes(payment.status)) {
      return { ok: false as const, error: "Status pembayaran tidak mengizinkan QRIS ini." };
    }

    const { data: order } = await (context as Ctx).supabase
      .from("orders")
      .select("order_number, status, expired_at")
      .eq("id", payment.order_id)
      .maybeSingle();
    if (order?.status !== "awaiting_payment") {
      return { ok: false as const, error: "Pesanan tidak lagi menunggu pembayaran." };
    }

    const amount = Number(payment.expected_amount);
    if (!Number.isSafeInteger(amount) || amount < sq.SHOPEEPAY_QRIS_MIN_AMOUNT) {
      return { ok: false as const, error: "Nominal tagihan terlalu kecil untuk QRIS." };
    }
    if (amount > cfg.maxAmount) {
      return {
        ok: false as const,
        unavailable: true,
        shouldFailover: true,
        error: `Nominal di atas Rp${cfg.maxAmount.toLocaleString("id-ID")} dialihkan ke QRIS cadangan.`,
      };
    }

    const deadlineIso = payment.expired_at ?? order.expired_at;
    const deadlineMs = deadlineIso ? new Date(deadlineIso).getTime() : null;
    if (deadlineMs !== null && deadlineMs <= Date.now() + 60_000) {
      return { ok: false as const, error: "Batas waktu pembayaran sudah lewat." };
    }

    const existing = sq.parseStoredShopeepayQris(payment.qr_reference);
    if (
      !data.refresh &&
      payment.status !== "rejected" &&
      existing &&
      existing.amount === amount &&
      new Date(existing.expiredAt).getTime() > Date.now() + 60_000
    ) {
      return { ok: true as const, qris: toClientShopeepayQris(existing), payUrl: "" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count } = await supabaseAdmin
      .from("payment_events")
      .select("id", { count: "exact", head: true })
      .eq("provider", "shopeepay_qris")
      .eq("payment_id", payment.id)
      .eq("event_type", "qris.issued");
    if ((count ?? 0) >= 15) {
      return {
        ok: false as const,
        error: "Terlalu banyak QRIS dibuat untuk tagihan ini. Hubungi admin.",
      };
    }

    const maxTtlFromDeadline =
      deadlineMs !== null ? Math.floor((deadlineMs - Date.now()) / 1000) : cfg.expiryMinutes * 60;
    const issued = await sq.issueShopeepayQrisPayment({
      cfg,
      targetType: "order_payment",
      targetId: payment.id,
      baseAmount: amount,
      ttlSeconds: Math.min(cfg.expiryMinutes * 60, Math.max(180, maxTtlFromDeadline)),
      previousStored: existing,
      verifyTokenBeforeIssue: true,
    });
    if (!issued.ok) {
      return {
        ok: false as const,
        unavailable: issued.shouldFailover,
        shouldFailover: issued.shouldFailover,
        error: issued.message,
      };
    }

    const stored = issued.stored;
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("payments")
      .update({
        ...(payment.status === "rejected" ? { status: "waiting_payment" } : {}),
        provider: "shopeepay_qris",
        method: "qris",
        qr_reference: JSON.stringify(stored),
        payment_url: "",
        external_transaction_id: stored.reservationId,
      })
      .eq("id", payment.id)
      .eq("status", payment.status)
      .eq("provider", payment.provider)
      .eq("method", payment.method)
      .eq("expected_amount", payment.expected_amount)
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      await sq.cancelShopeepayQrisReservation("order_payment", payment.id);
      return {
        ok: false as const,
        error: "Status pembayaran berubah. Muat ulang pesanan sebelum melanjutkan.",
      };
    }

    if (payment.provider && payment.provider !== "shopeepay_qris") {
      const { cancelActiveGatewayQrForPayment } = await import("./payment-reconciliation.server");
      await cancelActiveGatewayQrForPayment(payment, "switched to shopeepay_qris");
    }

    return { ok: true as const, qris: toClientShopeepayQris(stored), payUrl: "" };
  });

/** Cek status mutasi ShopeePay QRIS ke gateway lalu lunasi order secara atomik bila terverifikasi. */
export const checkShopeepayQrisPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ paymentId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: payment } = await (context as Ctx).supabase
      .from("payments")
      .select("id, order_id, payment_number, status, expected_amount, qr_reference, external_transaction_id")
      .eq("id", data.paymentId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();
    if (!payment) return { ok: false as const, error: "Pembayaran tidak ditemukan." };
    if (payment.status === "paid") return { ok: true as const, status: "paid" as const };

    const sq = await import("./shopeepay-qris.server");
    const cfg = await sq.loadShopeepayQrisConfig();
    if (!cfg) return { ok: true as const, status: "unavailable" as const };

    const limited = await enforceRateLimit(context.userId, "qris.check");
    if (limited) return { ok: true as const, status: "pending" as const };

    const outcome = await sq.verifyAndSettleShopeepayQrisOrder(cfg, payment);
    if (outcome.status === "failed") {
      return {
        ok: true as const,
        status: "failed" as const,
        message: outcome.error,
      };
    }
    return {
      ok: true as const,
      status: outcome.status,
      ...(outcome.status === "waiting_payment" && outcome.cooldownSecondsLeft
        ? {
          cooldownSecondsLeft: outcome.cooldownSecondsLeft,
        }
        : {}),
    };
  });

function toClientShopeepayQris(
  stored: import("./shopeepay-qris.server").ShopeepayQrisStoredPayment,
) {
  return {
    payUrl: "",
    qrString: stored.qrString,
    amount: stored.amount,
    fee: 0,
    uniqueCode: stored.uniqueCode,
    total: stored.totalPayment,
    expiredAt: stored.expiredAt,
    reference: stored.reservationId,
  };
}

function toClientDigitalpedia(
  stored: import("./digitalpedia.server").DigitalpediaStoredPayment,
) {
  return {
    payUrl: "",
    qrImageUrl: stored.qrImageUrl || undefined,
    amount: stored.amount,
    fee: stored.fee,
    uniqueCode: stored.uniqueCode,
    total: stored.totalPayment,
    expiredAt: stored.expiredAt,
    reference: stored.depositId,
  };
}

function toClientSennpayy(stored: import("./sennpayy.server").SennpayyStoredPayment) {
  return {
    payUrl: stored.payUrl,
    qrImageUrl: stored.qrImageUrl ?? undefined,
    amount: stored.amount,
    fee: stored.fee,
    uniqueCode: stored.uniqueCode,
    total: stored.payableAmount,
    expiredAt: stored.expiredAt,
    reference: stored.externalId,
    isSandbox: stored.isSandbox,
  };
}

function toClientQr(stored: import("./shopeepay.server").ShopeepayStoredQr) {
  return {
    payUrl: stored.payUrl,
    amount: stored.amount,
    fee: stored.fee,
    total: stored.total,
    expiredAt: stored.expiredAt,
    qrString: stored.qrString,
    reference: stored.partnerReferenceNo,
  };
}

async function markIssued(
  admin: any,
  ref: string,
  status: "processed" | "failed" | "rejected",
  error: string | null,
) {
  const { issuedEventId } = await import("./shopeepay.server");
  const { error: updateError } = await admin
    .from("payment_events")
    .update({ processing_status: status, processed_at: new Date().toISOString(), error })
    .eq("provider", "shopeepay")
    .eq("external_event_id", issuedEventId(ref));
  if (updateError) console.error("[shopeepay] update qr.issued gagal:", updateError.message);
}

function parseQr(value: string | null): StoredQris | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    // Data QR milik provider lain (ShopeePay / ShopeePay QRIS / SennPayy / DigitalPedia) bukan QR SumoPod.
    if (
      parsed?.provider === "shopeepay" ||
      parsed?.provider === "shopeepay_qris" ||
      parsed?.provider === "sennpayy" ||
      parsed?.provider === "digitalpedia"
    ) {
      return null;
    }
    if (parsed && typeof parsed.payUrl === "string" && typeof parsed.expiredAt === "string")
      return parsed as StoredQris;
  } catch {
    return null;
  }
  return null;
}
