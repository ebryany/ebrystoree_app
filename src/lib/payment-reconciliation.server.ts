/**
 * Helper terpusat untuk kebersihan pembatalan QRIS gateway, tiket rekonsiliasi
 * pembayaran terlambat/ganda, dan hook pasca-pelunasan pesanan.
 */

export async function cancelActiveGatewayQrForPayment(
  payment: {
    id?: string | null;
    provider?: string | null;
    qr_reference?: string | null;
    external_transaction_id?: string | null;
  } | null,
  reason: string,
): Promise<void> {
  if (!payment?.provider) return;
  try {
    if (payment.provider === "shopeepay_qris" && payment.id) {
      const sq = await import("./shopeepay-qris.server");
      await sq.cancelShopeepayQrisReservation("order_payment", payment.id).catch(() => {});
    } else if (payment.provider === "shopeepay" && payment.qr_reference) {
      const sp = await import("./shopeepay.server");
      const cfg = sp.shopeepayConfig();
      const stored = sp.parseStoredQr(payment.qr_reference);
      if (cfg && stored?.partnerReferenceNo) {
        await sp.invalidateQr(cfg, stored.partnerReferenceNo, reason).catch(() => {});
      }
    } else if (payment.provider === "sennpayy") {
      const sp = await import("./sennpayy.server");
      const cfg = await sp.loadSennpayyConfig();
      const stored = sp.parseStoredSennpayy(payment.qr_reference ?? null);
      const invoiceId = stored?.invoiceId ?? payment.external_transaction_id ?? null;
      if (cfg && invoiceId) {
        await sp.cancelSennpayyInvoice(cfg, invoiceId).catch(() => {});
      }
    } else if (payment.provider === "digitalpedia") {
      const dp = await import("./digitalpedia.server");
      const cfg = await dp.loadDigitalpediaConfig();
      const stored = dp.parseStoredDigitalpedia(payment.qr_reference ?? null);
      const depositId = stored?.depositId ?? payment.external_transaction_id ?? null;
      if (cfg && depositId) {
        await dp.cancelDigitalpediaDeposit(cfg, depositId).catch(() => {});
      }
    }
  } catch (err) {
    console.error("[payment-reconcile] gagal membatalkan QR provider:", (err as Error)?.message);
  }
}

export async function createLatePaymentReconciliationTask(params: {
  sourceType: "payment" | "credit_topup";
  sourceId: string;
  referenceNumber: string;
  provider: string;
  amount: number;
  reason: string;
  providerRef?: string | null;
}): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const isTopup = params.sourceType === "credit_topup";
    const title = isTopup
      ? `Rekonsiliasi top-up terlambat/ganda ${params.referenceNumber}`
      : `Rekonsiliasi pembayaran terlambat/ganda ${params.referenceNumber}`;
    const refText = params.providerRef ? ` (ref ${params.providerRef})` : "";
    const description = `Dana ${params.provider.toUpperCase()} Rp${Math.trunc(params.amount)}${refText} terkonfirmasi masuk untuk ${params.referenceNumber}, namun tidak dapat dilunasi otomatis (${params.reason}). Periksa mutasi gateway lalu kembalikan ke saldo pembeli jika sah.`;
    const { error } = await supabaseAdmin.from("admin_tasks").insert({
      task_type: "late_payment_reconciliation",
      source_type: params.sourceType,
      source_id: params.sourceId,
      title,
      description,
      priority: "urgent",
    });
    if (error && error.code !== "23505") {
      console.error("[payment-reconcile] gagal membuat admin_task:", error.message);
    }
  } catch (err) {
    console.error("[payment-reconcile] error membuat admin_task:", (err as Error)?.message);
  }
}

export async function runPostOrderSettlementHooks(opts: {
  orderId?: string | null;
  paymentId?: string | null;
}): Promise<void> {
  const {
    enqueueDigiflazzReconcileJob,
    enqueueEmailDispatchJob,
    enqueueTelegramDispatchJob,
    enqueueWaDispatchJob,
  } = await import("./job-queue.server");

  // Pemicu fulfillment Digiflazz PPOB sebelum kirim Email/WA agar SN langsung masuk struk bila instan
  try {
    const { triggerDigiflazzFulfillmentForOrder } = await import("./digiflazz-runtime.server");
    await triggerDigiflazzFulfillmentForOrder({
      orderId: opts.orderId ?? null,
      paymentId: opts.paymentId ?? null,
    });
    // Jadwalkan pengecekan lanjutan 15 detik via BullMQ bila transaksi PPOB masih pending
    void enqueueDigiflazzReconcileJob({
      kind: "reconcile",
      orderId: opts.orderId ?? null,
      paymentId: opts.paymentId ?? null,
      limit: 10,
      delayMs: 15_000,
    });
  } catch (err) {
    console.error("[post-settle] digiflazz fulfillment gagal:", (err as Error)?.message);
    void enqueueDigiflazzReconcileJob({
      kind: "fulfill",
      orderId: opts.orderId ?? null,
      paymentId: opts.paymentId ?? null,
      delayMs: 5_000,
    });
  }
  try {
    const queued = await enqueueTelegramDispatchJob();
    if (!queued) {
      const { dispatchServiceOrderAlerts } = await import("./telegram.server");
      await dispatchServiceOrderAlerts();
    }
  } catch (err) {
    console.error("[post-settle] telegram dispatch gagal:", (err as Error)?.message);
  }
  try {
    const queued = await enqueueEmailDispatchJob({
      kind: "dispatch",
      limit: 10,
      orderId: opts.orderId ?? null,
    });
    if (!queued) {
      const { dispatchEmails } = await import("./email-dispatch.server");
      await dispatchEmails(10);
    }
  } catch (err) {
    console.error("[post-settle] email dispatch gagal:", (err as Error)?.message);
  }
  try {
    const queued = await enqueueWaDispatchJob({
      kind: "orders",
      limit: 10,
      orderId: opts.orderId ?? null,
    });
    if (!queued) {
      const { dispatchWhatsAppOrders } = await import("./wa-dispatch.server");
      await dispatchWhatsAppOrders(10);
    }
  } catch (err) {
    console.error("[post-settle] whatsapp dispatch gagal:", (err as Error)?.message);
  }
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let orderId = opts.orderId ?? null;
    if (!orderId && opts.paymentId) {
      const { data: pay } = await supabaseAdmin
        .from("payments")
        .select("order_id")
        .eq("id", opts.paymentId)
        .maybeSingle();
      orderId = (pay?.order_id as string | null) ?? null;
    }
    if (orderId) {
      // Auto-Struk Social Proof -> render sharp + Instagram MCP jalan non-blocking agar
      // tidak memblokir respons HTTP checkout / webhook pembayaran hingga 25 detik.
      void import("./wa-social-receipt.server")
        .then(({ enqueueSocialReceiptForOrder }) => enqueueSocialReceiptForOrder(orderId))
        .catch((err) => {
          console.error("[post-settle] social receipt gagal:", (err as Error)?.message);
        });

      // Jalankan pembersihan notif order.created usang & pencatatan analytics paralel
      await Promise.all([
        (async () => {
          try {
            await supabaseAdmin
              .from("notifications")
              .update({ read_at: new Date().toISOString() })
              .eq("related_type", "order")
              .eq("related_id", orderId)
              .in("type", ["order.created", "academic.order_created"])
              .is("read_at", null);
          } catch (err) {
            console.error(
              "[post-settle] gagal menandai notif order.created usang:",
              (err as Error)?.message,
            );
          }
        })(),
        (async () => {
          try {
            const { recordServerEvent } = await import("./analytics.server");
            await recordServerEvent({
              event: "payment_success",
              path: `/dashboard/pesanan/${orderId}`,
            });
          } catch (err) {
            console.error("[post-settle] analytics record gagal:", (err as Error)?.message);
          }
        })(),
      ]);
    }
  } catch (err) {
    console.error("[post-settle] analytics record gagal:", (err as Error)?.message);
  }
}
