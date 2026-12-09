import crypto from "node:crypto";
import { Hono } from "hono";
import {
  createManualTopupSchema,
  createQrisTopupSchema,
  prepareOrderProofSchema,
  prepareTopupProofSchema,
  safeExternalHref,
  startOrderQrisSchema,
  submitOrderProofSchema,
  submitTopupProofSchema,
  uuidSchema,
  type PaymentMethodsDTO,
  type PendingTopupDTO,
  type QrisInvoiceDTO,
} from "@ebrystore/shared";
import { rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";
import {
  cancelActiveGatewayQr,
  cancelDigitalpediaDeposit,
  cancelSennpayyInvoice,
  checkDigitalpediaDepositStatus,
  createDigitalpediaDeposit,
  createLatePaymentReconciliationTask,
  createSennpayyInvoice,
  DIGITALPEDIA_MAX_AMOUNT,
  DIGITALPEDIA_MIN_AMOUNT,
  getSennpayyInvoice,
  loadDigitalpediaConfig,
  loadManualAccount,
  loadSennpayyConfig,
  parseStoredJson,
  parseTopupMethods,
  runPostSettlementHooks,
  SENNPAYY_MAX_AMOUNT,
  SENNPAYY_MIN_AMOUNT,
  type DigitalpediaStoredPayment,
  type SennpayyIssuedRef,
  type SennpayyStoredPayment,
} from "../lib/payment-gateways.js";

const PAYABLE = new Set(["waiting_payment", "pending", "rejected"]);

const PROOF_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

function toQrisDto(payment: any, stored: Record<string, any> | null): QrisInvoiceDTO {
  const expectedAmount = Number(payment.expected_amount ?? 0);
  const fee = Number(stored?.fee ?? 0);
  const uniqueCode = Number(stored?.uniqueCode ?? 0);
  const total = Number(stored?.totalPayment ?? stored?.payableAmount ?? stored?.total ?? expectedAmount);
  return {
    paymentId: String(payment.id),
    paymentNumber: String(payment.payment_number ?? ""),
    provider: String(payment.provider ?? stored?.provider ?? "manual"),
    method: String(payment.method ?? "manual"),
    status: String(payment.status),
    amount: expectedAmount,
    fee,
    uniqueCode,
    total,
    qrImageUrl: safeExternalHref(stored?.qrImageUrl ?? null),
    qrString: typeof stored?.qrString === "string" ? stored.qrString : null,
    payUrl: safeExternalHref(stored?.payUrl ?? payment.payment_url ?? null),
    expiredAt: String(stored?.expiredAt ?? payment.expired_at ?? "") || null,
    isSandbox: Boolean(stored?.isSandbox),
    reuploadCount: Number(payment.reupload_count ?? 0),
  };
}

export function paymentRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  /** Daftar metode pembayaran & top-up aktif (sumber tunggal dari system_settings terenkripsi). */
  app.get("/methods", async (c) => {
    const admin = c.get("supabaseFactory").admin();
    const reader = admin ?? c.get("sb");

    const [dpCfg, spCfg, manualAccount, customRes] = await Promise.all([
      loadDigitalpediaConfig(admin),
      loadSennpayyConfig(admin),
      loadManualAccount(admin),
      reader
        .from("system_settings")
        .select("key, value")
        .in("key", ["custom_payment_methods", "qris_enabled"]),
    ]);

    const map = new Map<string, unknown>(
      ((customRes.data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
    );
    const dpOrder = Boolean(dpCfg?.enabled);
    const dpTopup = Boolean(dpCfg?.topupEnabled);
    const spOrder = Boolean(spCfg?.enabled);
    const spTopup = Boolean(spCfg?.topupEnabled);

    const payload: PaymentMethodsDTO = {
      qris: dpOrder || spOrder,
      digitalpedia: dpOrder,
      digitalpediaTopup: dpTopup,
      sennpayy: spOrder,
      sennpayyTopup: spTopup,
      manual: manualAccount.active,
      manualAccount,
      manualTopupMethods: parseTopupMethods(map.get("custom_payment_methods")),
    };

    return ok(c, payload);
  });

  /** Ambil tagihan pembayaran aktif milik pesanan. */
  app.get("/order/:orderId", async (c) => {
    const orderId = c.req.param("orderId");
    if (!uuidSchema.safeParse(orderId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const userId = c.get("userId");

    const { data: payment, error } = await sb
      .from("payments")
      .select(
        "id, payment_number, status, provider, method, expected_amount, expired_at, reupload_count, qr_reference, payment_url, external_transaction_id, order_id",
      )
      .eq("order_id", orderId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !payment) return fail(c, "NOT_FOUND", "Tagihan pembayaran belum tersedia.", 404);
    return ok(c, toQrisDto(payment, parseStoredJson(payment.qr_reference)));
  });

  /** Buat atau ambil QRIS aktif untuk pesanan (DigitalPedia H2H & SennPayy API v1). */
  app.post("/order/:orderId/qris", rateLimit("qris.create", 10, 60_000), async (c) => {
    const orderId = c.req.param("orderId");
    if (!uuidSchema.safeParse(orderId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, startOrderQrisSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const [dpCfg, spCfg, payRes, orderRes] = await Promise.all([
      loadDigitalpediaConfig(admin),
      loadSennpayyConfig(admin),
      sb
        .from("payments")
        .select(
          "id, payment_number, status, provider, method, expected_amount, expired_at, reupload_count, qr_reference, payment_url, external_transaction_id, order_id",
        )
        .eq("order_id", orderId)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      sb
        .from("orders")
        .select("id, order_number, status, expired_at")
        .eq("id", orderId)
        .eq("user_id", userId)
        .maybeSingle(),
    ]);

    const payment = payRes.data;
    const order = orderRes.data;
    if (payRes.error || !payment) return fail(c, "NOT_FOUND", "Pembayaran tidak ditemukan.", 404);
    if (payment.status === "paid") {
      return ok(c, toQrisDto(payment, parseStoredJson(payment.qr_reference)));
    }
    if (!PAYABLE.has(String(payment.status))) {
      return fail(c, "INVALID_STATE", "Status pembayaran tidak mengizinkan QRIS.", 400);
    }
    if (!order || order.status !== "awaiting_payment") {
      return fail(c, "ORDER_NOT_PAYABLE", "Pesanan tidak lagi menunggu pembayaran.", 400);
    }

    const amount = Number(payment.expected_amount);
    if (!Number.isSafeInteger(amount) || amount < 500) {
      return fail(c, "INVALID_AMOUNT", "Nominal tagihan tidak valid untuk QRIS.", 400);
    }

    const deadlineIso = payment.expired_at ?? order.expired_at;
    const deadlineMs = deadlineIso ? Date.parse(String(deadlineIso)) : Number.NaN;
    if (Number.isFinite(deadlineMs) && deadlineMs <= Date.now() + 60_000) {
      return fail(c, "PAYMENT_EXPIRED", "Batas waktu pembayaran pesanan sudah lewat.", 400);
    }

    // Pilih penyedia QRIS aktif: utamakan pilihan user bila aktif, fallback ke penyedia aktif lain.
    const requested = body.data.provider;
    let targetProvider: "digitalpedia" | "sennpayy" | null = null;
    if (requested === "sennpayy" && spCfg?.enabled) targetProvider = "sennpayy";
    else if (requested === "digitalpedia" && dpCfg?.enabled) targetProvider = "digitalpedia";
    else if (dpCfg?.enabled) targetProvider = "digitalpedia";
    else if (spCfg?.enabled) targetProvider = "sennpayy";

    if (!targetProvider) {
      return fail(
        c,
        "QRIS_UNAVAILABLE",
        "Layanan QRIS sedang belum aktif saat ini. Gunakan Saldo MyPay atau Transfer Manual.",
        503,
      );
    }

    const existing = parseStoredJson(payment.qr_reference);
    const existingExpiryMs = existing?.expiredAt ? Date.parse(String(existing.expiredAt)) : 0;
    const canReuse =
      !body.data.refresh &&
      payment.status !== "rejected" &&
      payment.provider === targetProvider &&
      existing &&
      existing.provider === targetProvider &&
      Number(existing.amount) === amount &&
      existingExpiryMs > Date.now() + 60_000 &&
      (targetProvider === "digitalpedia" ? Boolean(existing.qrImageUrl) : Boolean(existing.payUrl));

    if (canReuse) {
      return ok(c, toQrisDto(payment, existing));
    }

    const writer = admin ?? sb;

    if (targetProvider === "digitalpedia") {
      if (!dpCfg || amount < DIGITALPEDIA_MIN_AMOUNT || amount > DIGITALPEDIA_MAX_AMOUNT) {
        return fail(
          c,
          "AMOUNT_OUT_OF_RANGE",
          "Nominal QRIS DigitalPedia harus antara Rp 500 hingga Rp 1.000.000.",
          400,
        );
      }

      if (admin) {
        const { count } = await admin
          .from("payment_events")
          .select("id", { count: "exact", head: true })
          .eq("provider", "digitalpedia")
          .eq("payment_id", payment.id)
          .eq("event_type", "deposit.issued");
        if ((count ?? 0) >= 15) {
          return fail(
            c,
            "TOO_MANY_QR",
            "Terlalu banyak QRIS dibuat untuk tagihan ini. Hubungi admin.",
            429,
          );
        }
      }

      const created = await createDigitalpediaDeposit(dpCfg, amount);
      if (!created.ok) {
        return fail(c, "QRIS_CREATE_FAILED", created.message, 502);
      }

      const dep = created.deposit;
      const prevRefs: string[] =
        existing?.provider === "digitalpedia" && Array.isArray(existing.references)
          ? existing.references.map(String)
          : existing?.provider === "digitalpedia" && existing.depositId
            ? [String(existing.depositId)]
            : [];
      const stored: DigitalpediaStoredPayment = {
        provider: "digitalpedia",
        depositId: dep.id,
        references: Array.from(new Set([...prevRefs, dep.id])),
        amount: dep.amount,
        fee: dep.fee,
        uniqueCode: dep.uniqueCode,
        totalPayment: dep.totalPayment,
        total: dep.totalPayment,
        payUrl: "",
        qrImageUrl: dep.qrImageUrl,
        expiredAt: dep.expiredAt,
      };

      const { data: updated, error: updErr } = await writer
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
        .eq("expected_amount", payment.expected_amount)
        .select(
          "id, payment_number, status, provider, method, expected_amount, expired_at, reupload_count, qr_reference, payment_url",
        )
        .maybeSingle();

      if (updErr || !updated) {
        await cancelDigitalpediaDeposit(dpCfg, dep.id);
        return fail(
          c,
          "CONFLICT",
          "Status pembayaran berubah. Muat ulang pesanan sebelum melanjutkan.",
          409,
        );
      }

      if (admin) {
        const { error: evErr } = await admin.from("payment_events").insert({
          provider: "digitalpedia",
          external_event_id: `${dep.id}:deposit.issued`,
          payment_id: payment.id,
          event_type: "deposit.issued",
          signature_valid: true,
          processing_status: "processed",
          processed_at: new Date().toISOString(),
          amount: dep.amount,
          currency: "IDR",
          provider_transaction_id: dep.id,
          payment_status: dep.status,
          metadata: {
            depositId: dep.id,
            fee: dep.fee,
            uniqueCode: dep.uniqueCode,
            totalPayment: dep.totalPayment,
          },
        });
        if (evErr && evErr.code !== "23505") {
          console.error("[mobile-api:payments] gagal mencatat deposit.issued:", evErr.message);
        }
      }

      if (existing?.provider === "digitalpedia" && existing.depositId && existing.depositId !== dep.id) {
        await cancelDigitalpediaDeposit(dpCfg, String(existing.depositId));
      } else if (payment.provider && payment.provider !== "digitalpedia") {
        await cancelActiveGatewayQr(admin, payment, "switched to digitalpedia");
      }

      return ok(c, toQrisDto(updated, stored));
    }

    // SennPayy API v1
    if (!spCfg || amount < SENNPAYY_MIN_AMOUNT || amount > SENNPAYY_MAX_AMOUNT) {
      return fail(
        c,
        "AMOUNT_OUT_OF_RANGE",
        "Nominal pembayaran SennPayy harus antara Rp 1.000 hingga Rp 10.000.000.",
        400,
      );
    }

    let attempt = 0;
    if (admin) {
      const { count } = await admin
        .from("payment_events")
        .select("id", { count: "exact", head: true })
        .eq("provider", "sennpayy")
        .eq("payment_id", payment.id)
        .eq("event_type", "invoice.issued");
      attempt = count ?? 0;
      if (attempt >= 20) {
        return fail(
          c,
          "TOO_MANY_QR",
          "Terlalu banyak tagihan QRIS dibuat untuk pesanan ini. Hubungi admin.",
          429,
        );
      }
    }

    const baseNum = String(payment.payment_number || payment.id.slice(0, 12));
    const externalId = attempt <= 0 ? baseNum : `${baseNum}-R${attempt}`;
    const created = await createSennpayyInvoice(spCfg, {
      externalId,
      amount,
      title: `Pesanan ${order.order_number ?? baseNum}`,
    });

    if (!created.ok) {
      return fail(c, "QRIS_CREATE_FAILED", created.message, 502);
    }

    const inv = created.invoice;
    const prevSpRefs: SennpayyIssuedRef[] =
      existing?.provider === "sennpayy" && Array.isArray(existing.references)
        ? existing.references
        : existing?.provider === "sennpayy" && existing.invoiceId && existing.externalId
          ? [{ invoiceId: String(existing.invoiceId), externalId: String(existing.externalId) }]
          : [];
    const nextSpRefs: SennpayyIssuedRef[] = [
      ...prevSpRefs.filter((r) => r.invoiceId !== inv.id && r.externalId !== inv.externalId),
      { invoiceId: inv.id, externalId: inv.externalId },
    ];

    const stored: SennpayyStoredPayment = {
      provider: "sennpayy",
      invoiceId: inv.id,
      externalId: inv.externalId,
      references: nextSpRefs,
      sennpayyProvider: inv.provider,
      amount: inv.amount,
      fee: inv.feeAmount,
      feeBearer: inv.feeBearer,
      payableAmount: inv.payableAmount,
      netAmount: inv.netAmount,
      uniqueCode: inv.uniqueCode,
      total: inv.payableAmount,
      payUrl: inv.paymentUrl,
      qrImageUrl: inv.qrImageUrl,
      expiredAt: inv.expiresAt,
      invoiceExpiresAt: inv.expiresAt,
      isSandbox: spCfg.mode === "sandbox",
    };

    const { data: updated, error: updErr } = await writer
      .from("payments")
      .update({
        ...(payment.status === "rejected" ? { status: "waiting_payment" } : {}),
        provider: "sennpayy",
        method: "qris",
        qr_reference: JSON.stringify(stored),
        payment_url: inv.paymentUrl,
        external_transaction_id: inv.id,
      })
      .eq("id", payment.id)
      .eq("status", payment.status)
      .eq("expected_amount", payment.expected_amount)
      .select(
        "id, payment_number, status, provider, method, expected_amount, expired_at, reupload_count, qr_reference, payment_url",
      )
      .maybeSingle();

    if (updErr || !updated) {
      await cancelSennpayyInvoice(spCfg, inv.id);
      return fail(
        c,
        "CONFLICT",
        "Status pembayaran berubah. Muat ulang pesanan sebelum melanjutkan.",
        409,
      );
    }

    if (admin) {
      const { error: evErr } = await admin.from("payment_events").insert({
        provider: "sennpayy",
        external_event_id: `${inv.externalId}:invoice.issued`,
        payment_id: payment.id,
        event_type: "invoice.issued",
        signature_valid: true,
        processing_status: "processed",
        processed_at: new Date().toISOString(),
        amount: inv.amount,
        currency: "IDR",
        provider_transaction_id: inv.id,
        payment_status: inv.status,
        metadata: { invoiceId: inv.id, externalId: inv.externalId },
      });
      if (evErr && evErr.code !== "23505") {
        console.error("[mobile-api:payments] gagal mencatat invoice.issued:", evErr.message);
      }
    }

    if (existing?.provider === "sennpayy" && existing.invoiceId && existing.invoiceId !== inv.id) {
      await cancelSennpayyInvoice(spCfg, String(existing.invoiceId));
    } else if (payment.provider && payment.provider !== "sennpayy") {
      await cancelActiveGatewayQr(admin, payment, "switched to sennpayy");
    }

    return ok(c, toQrisDto(updated, stored));
  });

  /** Cek status pembayaran QRIS (DigitalPedia & SennPayy) dengan fail-closed settlement & rekonsiliasi. */
  app.post("/:paymentId/check", rateLimit("qris.check", 15, 60_000), async (c) => {
    const paymentId = c.req.param("paymentId");
    if (!uuidSchema.safeParse(paymentId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const { data: payment } = await sb
      .from("payments")
      .select("id, payment_number, status, provider, expected_amount, qr_reference, external_transaction_id")
      .eq("id", paymentId)
      .eq("user_id", userId)
      .maybeSingle();

    if (!payment) return fail(c, "NOT_FOUND", "Pembayaran tidak ditemukan.", 404);
    if (payment.status === "paid") return ok(c, { status: "paid", cooldownSecondsLeft: 0 });
    if (!admin) return ok(c, { status: String(payment.status), cooldownSecondsLeft: 0 });

    const stored = parseStoredJson(payment.qr_reference);
    const expectedAmount = Number(payment.expected_amount);

    if (payment.provider === "digitalpedia") {
      const cfg = await loadDigitalpediaConfig(admin);
      if (!cfg) return ok(c, { status: "unavailable", cooldownSecondsLeft: 0 });

      const refs: string[] = [];
      if (Array.isArray(stored?.references)) {
        for (const r of stored.references) if (typeof r === "string" && r.trim()) refs.push(r.trim());
      }
      const primaryId = String(stored?.depositId ?? payment.external_transaction_id ?? "").trim();
      if (primaryId && !refs.includes(primaryId)) refs.push(primaryId);
      if (refs.length === 0) return ok(c, { status: "pending", cooldownSecondsLeft: 0 });

      let lastCooldown = 0;
      let sawExpired = false;

      for (const depositId of [...refs].reverse()) {
        const res = await checkDigitalpediaDepositStatus(cfg, depositId);
        if (!res.ok) continue;
        if (res.status === "expired" || res.status === "canceled") {
          sawExpired = true;
          continue;
        }
        if (res.status !== "success") {
          lastCooldown = Math.max(lastCooldown, res.cooldownSecondsLeft);
          continue;
        }

        // Validasi kecocokan nominal tersimpan sebelum pelunasan
        if (stored?.amount != null && Number(stored.amount) !== expectedAmount) {
          await createLatePaymentReconciliationTask(admin, {
            sourceType: "payment",
            sourceId: payment.id,
            referenceNumber: String(payment.payment_number),
            provider: "digitalpedia",
            amount: Number(stored.amount),
            reason: "amount_mismatch",
            providerRef: depositId,
          });
          return fail(
            c,
            "AMOUNT_MISMATCH",
            "Pembayaran terdeteksi namun nominal berbeda dari tagihan. Tim kami akan memeriksanya.",
            409,
          );
        }

        // Invariant baseline: teruskan expected_amount (BUKAN total_payment) agar fee tidak dikreditkan sebagai overpay.
        const { data: settledData, error: settleErr } = await admin.rpc("settle_gateway_payment", {
          _payment_id: payment.id,
          _provider: "digitalpedia",
          _provider_ref: depositId,
          _paid_amount: expectedAmount,
          _method: "qris",
        });

        if (settleErr) {
          console.error("[mobile-api:payments] settle_gateway_payment digitalpedia gagal:", {
            paymentId: payment.id,
            depositId,
            error: settleErr.message,
          });
          if (
            settleErr.message.includes("ORDER_NOT_PAYABLE") ||
            settleErr.message.includes("INVALID_STATE")
          ) {
            await createLatePaymentReconciliationTask(admin, {
              sourceType: "payment",
              sourceId: payment.id,
              referenceNumber: String(payment.payment_number),
              provider: "digitalpedia",
              amount: expectedAmount,
              reason: settleErr.message,
              providerRef: depositId,
            });
          }
          return fail(
            c,
            "SETTLE_FAILED",
            "Pembayaran terdeteksi di gateway, namun gagal diproses otomatis. Tiket rekonsiliasi telah dibuat untuk admin.",
            409,
          );
        }

        const already = (settledData as { already_settled?: boolean } | null)?.already_settled === true;
        if (!already) {
          const { error: settleEvErr } = await admin.from("payment_events").insert({
            provider: "digitalpedia",
            external_event_id: `${depositId}:payment.settled`,
            payment_id: payment.id,
            event_type: "payment.settled",
            signature_valid: true,
            processing_status: "processed",
            processed_at: new Date().toISOString(),
            amount: expectedAmount,
            currency: "IDR",
            provider_transaction_id: depositId,
            payment_status: "paid",
            metadata: { source: "mobile_check", depositId },
          });
          if (settleEvErr && settleEvErr.code !== "23505") {
            console.error("[mobile-api:payments] gagal mencatat payment.settled:", settleEvErr.message);
          }
          await runPostSettlementHooks(admin, { paymentId: payment.id });
        }
        return ok(c, { status: "paid", cooldownSecondsLeft: 0 });
      }

      return ok(c, {
        status: sawExpired && lastCooldown === 0 ? "expired" : "pending",
        cooldownSecondsLeft: lastCooldown,
      });
    }

    if (payment.provider === "sennpayy") {
      const cfg = await loadSennpayyConfig(admin);
      if (!cfg) return ok(c, { status: "unavailable", cooldownSecondsLeft: 0 });

      const refs: SennpayyIssuedRef[] = Array.isArray(stored?.references)
        ? stored.references
        : stored?.invoiceId && stored?.externalId
          ? [{ invoiceId: String(stored.invoiceId), externalId: String(stored.externalId) }]
          : payment.external_transaction_id
            ? [{ invoiceId: String(payment.external_transaction_id), externalId: "" }]
            : [];

      let sawExpired = false;
      for (const ref of [...refs].reverse()) {
        if (!ref.invoiceId) continue;
        const res = await getSennpayyInvoice(cfg, ref.invoiceId);
        if (!res.ok) continue;
        const inv = res.invoice;
        if (inv.status === "expired" || inv.status === "cancelled" || inv.status === "canceled") {
          sawExpired = true;
          continue;
        }
        if (inv.status !== "paid") continue;

        if (inv.amount !== expectedAmount || inv.payableAmount < expectedAmount) {
          await createLatePaymentReconciliationTask(admin, {
            sourceType: "payment",
            sourceId: payment.id,
            referenceNumber: String(payment.payment_number),
            provider: "sennpayy",
            amount: inv.amount,
            reason: "amount_mismatch",
            providerRef: inv.id,
          });
          return fail(
            c,
            "AMOUNT_MISMATCH",
            "Pembayaran SennPayy terdeteksi namun nominal berbeda dari tagihan. Tim kami akan memeriksanya.",
            409,
          );
        }

        const { data: settledData, error: settleErr } = await admin.rpc("settle_gateway_payment", {
          _payment_id: payment.id,
          _provider: "sennpayy",
          _provider_ref: inv.id,
          _paid_amount: expectedAmount,
          _method: "qris",
        });

        if (settleErr) {
          console.error("[mobile-api:payments] settle_gateway_payment sennpayy gagal:", {
            paymentId: payment.id,
            invoiceId: inv.id,
            error: settleErr.message,
          });
          if (
            settleErr.message.includes("ORDER_NOT_PAYABLE") ||
            settleErr.message.includes("INVALID_STATE")
          ) {
            await createLatePaymentReconciliationTask(admin, {
              sourceType: "payment",
              sourceId: payment.id,
              referenceNumber: String(payment.payment_number),
              provider: "sennpayy",
              amount: expectedAmount,
              reason: settleErr.message,
              providerRef: inv.id,
            });
          }
          return fail(
            c,
            "SETTLE_FAILED",
            "Pembayaran terdeteksi di SennPayy, namun gagal diproses otomatis. Tiket rekonsiliasi telah dibuat untuk admin.",
            409,
          );
        }

        const already = (settledData as { already_settled?: boolean } | null)?.already_settled === true;
        if (!already) {
          const { error: settleEvErr } = await admin.from("payment_events").insert({
            provider: "sennpayy",
            external_event_id: `${inv.externalId || inv.id}:payment.settled`,
            payment_id: payment.id,
            event_type: "payment.settled",
            signature_valid: true,
            processing_status: "processed",
            processed_at: new Date().toISOString(),
            amount: expectedAmount,
            currency: "IDR",
            provider_transaction_id: inv.id,
            payment_status: "paid",
            metadata: { source: "mobile_check", invoiceId: inv.id, externalId: inv.externalId },
          });
          if (settleEvErr && settleEvErr.code !== "23505") {
            console.error("[mobile-api:payments] gagal mencatat payment.settled:", settleEvErr.message);
          }
          await runPostSettlementHooks(admin, { paymentId: payment.id });
        }
        return ok(c, { status: "paid", cooldownSecondsLeft: 0 });
      }

      return ok(c, { status: sawExpired ? "expired" : "pending", cooldownSecondsLeft: 0 });
    }

    return ok(c, { status: String(payment.status), cooldownSecondsLeft: 0 });
  });

  /** Pindahkan metode pembayaran pesanan dari QRIS ke Transfer Manual (sebelum lunas). */
  app.post("/order/:orderId/switch-manual", rateLimit("qris.create", 10, 60_000), async (c) => {
    const orderId = c.req.param("orderId");
    if (!uuidSchema.safeParse(orderId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const manualAccount = await loadManualAccount(admin);
    if (!manualAccount.active) {
      return fail(c, "MANUAL_PAYMENT_UNAVAILABLE", "Pembayaran transfer manual sedang tidak aktif.", 400);
    }

    const { data: payment } = await sb
      .from("payments")
      .select("id, provider, qr_reference, external_transaction_id")
      .eq("order_id", orderId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!payment) return fail(c, "NOT_FOUND", "Tagihan pembayaran tidak ditemukan.", 404);

    const { error } = await sb.rpc("switch_payment_to_manual", {
      _payment_id: payment.id,
    });
    if (error) return fail(c, "SWITCH_MANUAL_FAILED", error, 400);

    if (payment.provider && payment.provider !== "manual") {
      await cancelActiveGatewayQr(admin, payment, "switched to manual");
    }

    return ok(c, { switched: true, paymentId: String(payment.id) });
  });

  /** Siapkan signed upload URL untuk bukti transfer manual PESANAN (`payment-proofs`). */
  app.post("/order/:orderId/proof/prepare", rateLimit("payment.proof", 10, 60_000), async (c) => {
    const orderId = c.req.param("orderId");
    if (!uuidSchema.safeParse(orderId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, prepareOrderProofSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const account = await loadManualAccount(admin);
    if (!account.active) {
      return fail(c, "MANUAL_PAYMENT_UNAVAILABLE", "Pembayaran manual sedang tidak tersedia.", 400);
    }

    const { data: payment } = await sb
      .from("payments")
      .select("id, provider, method, status, expired_at, reupload_count, orders!inner(status)")
      .eq("order_id", orderId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const orderStatus = (payment as any)?.orders?.status;
    const expiredMs = payment?.expired_at ? Date.parse(String(payment.expired_at)) : Number.NaN;
    const isExpired = Number.isFinite(expiredMs) && expiredMs <= Date.now();
    if (
      !payment ||
      payment.method !== "manual" ||
      !PAYABLE.has(String(payment.status)) ||
      orderStatus !== "awaiting_payment" ||
      isExpired ||
      Number(payment.reupload_count ?? 0) > account.reuploadLimit
    ) {
      return fail(c, "INVALID_STATE", "Tagihan ini belum mengizinkan unggah bukti transfer manual.", 400);
    }

    const ext = PROOF_EXT[body.data.mimeType];
    const path = `${userId}/${payment.id}/${crypto.randomUUID()}.${ext}`;
    const signer = admin ?? sb;
    const { data: signed, error } = await signer.storage
      .from("payment-proofs")
      .createSignedUploadUrl(path);

    if (error || !signed) {
      return fail(c, "UPLOAD_PREPARE_FAILED", "Gagal menyiapkan unggahan bukti pembayaran.", 500);
    }

    return ok(c, {
      paymentId: String(payment.id),
      bucket: "payment-proofs",
      path,
      token: String(signed.token),
      signedUrl: (signed as any).signedUrl ? String((signed as any).signedUrl) : null,
    });
  });

  /** Kirim bukti transfer manual PESANAN (`submit_payment_proof`). */
  app.post("/order/:orderId/proof/submit", rateLimit("payment.proof", 10, 60_000), async (c) => {
    const orderId = c.req.param("orderId");
    if (!uuidSchema.safeParse(orderId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, submitOrderProofSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const userId = c.get("userId");

    const { data: payment } = await sb
      .from("payments")
      .select("id")
      .eq("order_id", orderId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!payment) return fail(c, "NOT_FOUND", "Tagihan pembayaran tidak ditemukan.", 404);

    if (
      !body.data.filePath.startsWith(`${userId}/${payment.id}/`) ||
      body.data.filePath.includes("..") ||
      body.data.filePath.includes("\\")
    ) {
      return fail(c, "INVALID_PATH", "Berkas bukti tidak valid.", 400);
    }

    const { data: result, error } = await sb.rpc("submit_payment_proof", {
      _payment_id: payment.id,
      _file_path: body.data.filePath,
      _original_filename: body.data.originalFilename,
      _mime_type: body.data.mimeType,
      _size_bytes: body.data.sizeBytes,
      _sender_name: body.data.senderName,
      _amount_claimed: body.data.amountClaimed,
      _note: body.data.note ?? null,
    });
    if (error) return fail(c, "PROOF_SUBMIT_FAILED", error, 400);
    return ok(c, { submitted: true, result });
  });

  /** Ambil top-up MyPay yang masih menunggu pembayaran. */
  app.get("/topup/pending", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");

    const { data } = await sb
      .from("credit_topups")
      .select("id, topup_number, provider, amount, status, expires_at, method_snapshot, proof_submitted_at, qr_reference")
      .eq("user_id", userId)
      .eq("status", "waiting_payment")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!data) return ok(c, null as PendingTopupDTO | null);
    const qr = parseStoredJson(data.qr_reference);
    const m = data.method_snapshot as any;

    const dto: PendingTopupDTO = {
      id: String(data.id),
      topupNumber: String(data.topup_number),
      provider: String(data.provider ?? "manual"),
      amount: Number(data.amount ?? 0),
      status: String(data.status),
      expiresAt: (data.expires_at as string | null) ?? null,
      proofSubmitted: Boolean(data.proof_submitted_at),
      method: m
        ? {
            id: String(m.id ?? ""),
            name: String(m.name ?? m.label ?? "Transfer Manual"),
            type: String(m.type ?? "bank"),
            accountNumber: String(m.account_number ?? ""),
            accountName: String(m.account_name ?? ""),
            instructions: typeof m.instructions === "string" ? m.instructions : null,
          }
        : null,
      qris: qr
        ? {
            qrImageUrl: safeExternalHref(qr.qrImageUrl ?? null),
            payUrl: safeExternalHref(qr.payUrl ?? null),
            total: Number(qr.totalPayment ?? qr.payableAmount ?? qr.total ?? data.amount),
            fee: Number(qr.fee ?? 0),
            uniqueCode: Number(qr.uniqueCode ?? 0),
            isSandbox: Boolean(qr.isSandbox),
            reference: String(qr.depositId ?? qr.externalId ?? "") || null,
          }
        : null,
    };

    return ok(c, dto);
  });

  /** Buat permintaan Top-Up MyPay manual (10rb - 1jt) via RPC `create_credit_topup`. */
  app.post("/topup/manual", rateLimit("topup.create", 8, 60_000), async (c) => {
    const body = await parseJsonBody(c, createManualTopupSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");
    const reader = admin ?? sb;

    const { data: settings } = await reader
      .from("system_settings")
      .select("key, value")
      .in("key", ["custom_payment_methods", "topup_manual_deadline_hours"]);
    const map = new Map<string, unknown>((settings ?? []).map((r: any) => [String(r.key), r.value]));
    const methods = parseTopupMethods(map.get("custom_payment_methods"));
    const method = methods.find((m) => m.id === body.data.methodId);
    if (!method) return fail(c, "METHOD_UNAVAILABLE", "Metode pembayaran tidak tersedia.", 400);

    const deadlineHours = Math.min(72, Math.max(1, Number(map.get("topup_manual_deadline_hours") ?? 24)));
    const { data: topup, error } = await sb.rpc("create_credit_topup", {
      _amount: body.data.amount,
    });
    if (error || !topup) return fail(c, "TOPUP_CREATE_FAILED", error ?? "Isi saldo gagal dibuat.", 400);

    const expiresAt = new Date(Date.now() + deadlineHours * 3_600_000).toISOString();
    const writer = admin ?? sb;
    const { error: updErr } = await writer
      .from("credit_topups")
      .update({
        provider: "manual",
        method_snapshot: {
          id: method.id,
          name: method.name,
          type: method.type,
          account_number: method.accountNumber,
          account_name: method.accountName,
          instructions: method.instructions,
        },
        expires_at: expiresAt,
      })
      .eq("id", topup.id)
      .eq("user_id", userId)
      .eq("status", "waiting_payment");

    if (updErr) {
      await writer.from("credit_topups").update({ status: "cancelled" }).eq("id", topup.id);
      return fail(c, "TOPUP_PREPARE_FAILED", "Isi saldo gagal disiapkan. Coba lagi.", 500);
    }

    return ok(
      c,
      {
        id: String(topup.id),
        topupNumber: String(topup.topup_number),
        provider: "manual",
        amount: body.data.amount,
        status: "waiting_payment",
        expiresAt,
        proofSubmitted: false,
        method,
        qris: null,
      } satisfies PendingTopupDTO,
      undefined,
      201,
    );
  });

  /** Buat Top-Up MyPay QRIS instan (DigitalPedia H2H & SennPayy API v1). */
  app.post("/topup/qris", rateLimit("topup.create", 8, 60_000), async (c) => {
    const body = await parseJsonBody(c, createQrisTopupSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const [dpCfg, spCfg] = await Promise.all([
      loadDigitalpediaConfig(admin),
      loadSennpayyConfig(admin),
    ]);

    const requested = body.data.provider;
    let targetProvider: "digitalpedia" | "sennpayy" | null = null;
    if (requested === "sennpayy" && spCfg?.topupEnabled) targetProvider = "sennpayy";
    else if (requested === "digitalpedia" && dpCfg?.topupEnabled) targetProvider = "digitalpedia";
    else if (dpCfg?.topupEnabled) targetProvider = "digitalpedia";
    else if (spCfg?.topupEnabled) targetProvider = "sennpayy";

    if (!targetProvider) {
      return fail(
        c,
        "QRIS_UNAVAILABLE",
        "QRIS isi saldo sedang tidak aktif. Gunakan transfer manual.",
        503,
      );
    }

    const { data: topup, error } = await sb.rpc("create_credit_topup", {
      _amount: body.data.amount,
    });
    if (error || !topup) return fail(c, "TOPUP_CREATE_FAILED", error ?? "Isi saldo gagal dibuat.", 400);

    const writer = admin ?? sb;

    if (targetProvider === "digitalpedia" && dpCfg) {
      const created = await createDigitalpediaDeposit(dpCfg, body.data.amount);
      if (!created.ok) {
        await writer.from("credit_topups").update({ status: "cancelled" }).eq("id", topup.id);
        return fail(c, "QRIS_CREATE_FAILED", created.message, 502);
      }

      const dep = created.deposit;
      const stored: DigitalpediaStoredPayment = {
        provider: "digitalpedia",
        depositId: dep.id,
        references: [dep.id],
        amount: dep.amount,
        fee: dep.fee,
        uniqueCode: dep.uniqueCode,
        totalPayment: dep.totalPayment,
        total: dep.totalPayment,
        payUrl: "",
        qrImageUrl: dep.qrImageUrl,
        expiredAt: dep.expiredAt,
      };

      await writer
        .from("credit_topups")
        .update({
          provider: "digitalpedia",
          provider_payment_id: dep.id,
          qr_reference: JSON.stringify(stored),
          expires_at: dep.expiredAt,
        })
        .eq("id", topup.id)
        .eq("user_id", userId);

      return ok(
        c,
        {
          id: String(topup.id),
          topupNumber: String(topup.topup_number),
          provider: "digitalpedia",
          amount: body.data.amount,
          status: "waiting_payment",
          expiresAt: dep.expiredAt,
          proofSubmitted: false,
          method: null,
          qris: {
            qrImageUrl: stored.qrImageUrl || null,
            payUrl: null,
            total: dep.totalPayment,
            fee: dep.fee,
            uniqueCode: dep.uniqueCode,
            reference: dep.id,
          },
        } satisfies PendingTopupDTO,
        undefined,
        201,
      );
    }

    // SennPayy Top-Up
    if (spCfg) {
      const created = await createSennpayyInvoice(spCfg, {
        externalId: String(topup.topup_number),
        amount: body.data.amount,
        title: `Isi Saldo ${topup.topup_number}`,
      });
      if (!created.ok) {
        await writer.from("credit_topups").update({ status: "cancelled" }).eq("id", topup.id);
        return fail(c, "QRIS_CREATE_FAILED", created.message, 502);
      }

      const inv = created.invoice;
      const stored: SennpayyStoredPayment = {
        provider: "sennpayy",
        invoiceId: inv.id,
        externalId: inv.externalId,
        references: [{ invoiceId: inv.id, externalId: inv.externalId }],
        sennpayyProvider: inv.provider,
        amount: inv.amount,
        fee: inv.feeAmount,
        feeBearer: inv.feeBearer,
        payableAmount: inv.payableAmount,
        netAmount: inv.netAmount,
        uniqueCode: inv.uniqueCode,
        total: inv.payableAmount,
        payUrl: inv.paymentUrl,
        qrImageUrl: inv.qrImageUrl,
        expiredAt: inv.expiresAt,
        invoiceExpiresAt: inv.expiresAt,
        isSandbox: spCfg.mode === "sandbox",
      };

      await writer
        .from("credit_topups")
        .update({
          provider: "sennpayy",
          provider_payment_id: inv.id,
          qr_reference: JSON.stringify(stored),
          expires_at: inv.expiresAt,
        })
        .eq("id", topup.id)
        .eq("user_id", userId);

      return ok(
        c,
        {
          id: String(topup.id),
          topupNumber: String(topup.topup_number),
          provider: "sennpayy",
          amount: body.data.amount,
          status: "waiting_payment",
          expiresAt: inv.expiresAt,
          proofSubmitted: false,
          method: null,
          qris: {
            qrImageUrl: inv.qrImageUrl,
            payUrl: inv.paymentUrl,
            total: inv.payableAmount,
            fee: inv.feeAmount,
            uniqueCode: inv.uniqueCode,
            isSandbox: spCfg.mode === "sandbox",
            reference: inv.externalId,
          },
        } satisfies PendingTopupDTO,
        undefined,
        201,
      );
    }

    await writer.from("credit_topups").update({ status: "cancelled" }).eq("id", topup.id);
    return fail(c, "QRIS_UNAVAILABLE", "QRIS isi saldo sedang tidak aktif.", 503);
  });

  /** Cek status & lunasi Top-Up MyPay QRIS server-to-server (DigitalPedia & SennPayy). */
  app.post("/topup/:id/check", rateLimit("qris.check", 15, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const { data: topup } = await sb
      .from("credit_topups")
      .select("id, topup_number, provider, status, amount, provider_payment_id, qr_reference")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (!topup) return fail(c, "NOT_FOUND", "Permintaan isi saldo tidak ditemukan.", 404);
    if (topup.status === "paid") return ok(c, { status: "paid", cooldownSecondsLeft: 0 });
    if (!admin) return ok(c, { status: String(topup.status), cooldownSecondsLeft: 0 });

    const stored = parseStoredJson(topup.qr_reference);
    const expectedAmount = Number(topup.amount);

    if (topup.provider === "digitalpedia") {
      const cfg = await loadDigitalpediaConfig(admin);
      const depositId = String(stored?.depositId ?? topup.provider_payment_id ?? "").trim();
      if (!cfg || !depositId) return ok(c, { status: String(topup.status), cooldownSecondsLeft: 0 });

      const res = await checkDigitalpediaDepositStatus(cfg, depositId);
      if (!res.ok) return ok(c, { status: "pending", cooldownSecondsLeft: 30 });
      if (res.status === "expired" || res.status === "canceled") {
        return ok(c, { status: "expired", cooldownSecondsLeft: 0 });
      }
      if (res.status !== "success") {
        return ok(c, { status: "pending", cooldownSecondsLeft: res.cooldownSecondsLeft });
      }

      if (topup.status !== "waiting_payment") {
        await createLatePaymentReconciliationTask(admin, {
          sourceType: "credit_topup",
          sourceId: topup.id,
          referenceNumber: String(topup.topup_number),
          provider: "digitalpedia",
          amount: expectedAmount,
          reason: `topup status ${topup.status}`,
          providerRef: depositId,
        });
        return fail(
          c,
          "TOPUP_LATE_PAYMENT",
          "Dana terdeteksi pada top-up yang sudah tidak aktif. Tiket rekonsiliasi telah dibuat.",
          409,
        );
      }

      const { error: settleErr } = await admin.rpc("settle_credit_topup", {
        _topup_id: topup.id,
        _provider: "digitalpedia",
        _provider_ref: depositId,
        _paid_amount: expectedAmount,
      });

      if (settleErr) {
        console.error("[mobile-api:payments] settle_credit_topup digitalpedia gagal:", {
          topupId: topup.id,
          depositId,
          error: settleErr.message,
        });
        return fail(
          c,
          "TOPUP_SETTLE_FAILED",
          "Pembayaran terdeteksi namun penambahan saldo gagal diproses otomatis. Hubungi admin.",
          409,
        );
      }
      return ok(c, { status: "paid", cooldownSecondsLeft: 0 });
    }

    if (topup.provider === "sennpayy") {
      const cfg = await loadSennpayyConfig(admin);
      const invoiceId = String(stored?.invoiceId ?? topup.provider_payment_id ?? "").trim();
      if (!cfg || !invoiceId) return ok(c, { status: String(topup.status), cooldownSecondsLeft: 0 });

      const res = await getSennpayyInvoice(cfg, invoiceId);
      if (!res.ok) return ok(c, { status: "pending", cooldownSecondsLeft: 0 });
      const inv = res.invoice;
      if (inv.status === "expired" || inv.status === "cancelled" || inv.status === "canceled") {
        return ok(c, { status: "expired", cooldownSecondsLeft: 0 });
      }
      if (inv.status !== "paid") return ok(c, { status: "pending", cooldownSecondsLeft: 0 });

      if (inv.amount !== expectedAmount || inv.payableAmount < expectedAmount || topup.status !== "waiting_payment") {
        await createLatePaymentReconciliationTask(admin, {
          sourceType: "credit_topup",
          sourceId: topup.id,
          referenceNumber: String(topup.topup_number),
          provider: "sennpayy",
          amount: inv.amount,
          reason: topup.status !== "waiting_payment" ? `topup status ${topup.status}` : "amount_mismatch",
          providerRef: inv.id,
        });
        return fail(
          c,
          "TOPUP_RECONCILE_REQUIRED",
          "Pembayaran SennPayy terdeteksi namun memerlukan verifikasi admin.",
          409,
        );
      }

      const { error: settleErr } = await admin.rpc("settle_credit_topup", {
        _topup_id: topup.id,
        _provider: "sennpayy",
        _provider_ref: inv.id,
        _paid_amount: expectedAmount,
      });
      if (settleErr) {
        console.error("[mobile-api:payments] settle_credit_topup sennpayy gagal:", {
          topupId: topup.id,
          invoiceId: inv.id,
          error: settleErr.message,
        });
        return fail(
          c,
          "TOPUP_SETTLE_FAILED",
          "Pembayaran terdeteksi namun penambahan saldo gagal diproses otomatis. Hubungi admin.",
          409,
        );
      }
      return ok(c, { status: "paid", cooldownSecondsLeft: 0 });
    }

    return ok(c, { status: String(topup.status), cooldownSecondsLeft: 0 });
  });

  /** Batalkan Top-Up pending (dan batalkan QR gateway bila ada) agar user dapat membuat nominal baru. */
  app.post("/topup/:id/cancel", rateLimit("topup.create", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const { data: topup } = await sb
      .from("credit_topups")
      .select("id, provider, status, proof_submitted_at, provider_payment_id, qr_reference")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (!topup) return fail(c, "NOT_FOUND", "Permintaan isi saldo tidak ditemukan.", 404);
    if (topup.status !== "waiting_payment") {
      return fail(c, "INVALID_STATE", "Permintaan isi saldo sudah tidak dalam status menunggu bayar.", 400);
    }
    if (topup.proof_submitted_at) {
      return fail(c, "PROOF_ALREADY_SUBMITTED", "Bukti transfer sudah dikirim dan sedang diverifikasi.", 400);
    }

    const writer = admin ?? sb;
    const { data: cancelled, error } = await writer
      .from("credit_topups")
      .update({ status: "cancelled" })
      .eq("id", id)
      .eq("user_id", userId)
      .eq("status", "waiting_payment")
      .is("proof_submitted_at", null)
      .select("id")
      .maybeSingle();

    if (error || !cancelled) {
      return fail(c, "TOPUP_CANCEL_FAILED", "Gagal membatalkan permintaan isi saldo.", 409);
    }

    await cancelActiveGatewayQr(admin, topup, "topup cancelled by customer");
    return ok(c, { cancelled: true });
  });

  /** Siapkan signed upload URL untuk bukti transfer top-up di bucket `payment-proofs`. */
  app.post("/topup/:id/proof/prepare", rateLimit("payment.proof", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, prepareTopupProofSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const { data: topup } = await sb
      .from("credit_topups")
      .select("id, status, provider, expires_at, proof_submitted_at")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (!topup || topup.provider !== "manual" || topup.status !== "waiting_payment") {
      return fail(c, "INVALID_STATE", "Isi saldo tidak menerima bukti transfer.", 400);
    }
    if (topup.proof_submitted_at) {
      return fail(c, "ALREADY_SUBMITTED", "Bukti transfer sudah dikirim dan menunggu verifikasi.", 400);
    }

    const ext = PROOF_EXT[body.data.mimeType];
    const path = `${userId}/topup-${topup.id}/${crypto.randomUUID()}.${ext}`;
    const signer = admin ?? sb;
    const { data: signed, error } = await signer.storage
      .from("payment-proofs")
      .createSignedUploadUrl(path);

    if (error || !signed) {
      return fail(c, "UPLOAD_PREPARE_FAILED", "Gagal menyiapkan unggahan bukti.", 500);
    }

    return ok(c, {
      bucket: "payment-proofs",
      path,
      token: String(signed.token),
      signedUrl: (signed as any).signedUrl ? String((signed as any).signedUrl) : null,
    });
  });

  /** Kirim bukti transfer top-up manual (validasi ketat prefix pemilik, tanpa traversal). */
  app.post("/topup/:id/proof/submit", rateLimit("payment.proof", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, submitTopupProofSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const userId = c.get("userId");

    if (
      !body.data.filePath.startsWith(`${userId}/topup-${id}/`) ||
      body.data.filePath.includes("..") ||
      body.data.filePath.includes("\\")
    ) {
      return fail(c, "INVALID_PATH", "Berkas bukti tidak valid.", 400);
    }

    const { error } = await sb.rpc("submit_manual_topup_proof", {
      _topup_id: id,
      _file_path: body.data.filePath,
      _sender_name: body.data.senderName,
    });
    if (error) return fail(c, "PROOF_SUBMIT_FAILED", error, 400);
    return ok(c, { submitted: true });
  });

  return app;
}
