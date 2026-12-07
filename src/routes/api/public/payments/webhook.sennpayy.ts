import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const webhookPayloadSchema = z.object({
  event: z.string().min(1).max(60),
  invoice_id: z.string().min(1).max(120),
  external_id: z.string().min(1).max(120),
  status: z.string().min(1).max(40),
  amount: z.coerce.number().int().positive(),
  merchant_code: z.string().max(80).optional().nullable(),
  fee_amount: z.coerce.number().optional().nullable(),
  fee_bearer: z.string().max(30).optional().nullable(),
  payable_amount: z.coerce.number().optional().nullable(),
  net_amount: z.coerce.number().optional().nullable(),
  unique_code: z.coerce.number().optional().nullable(),
  provider: z.string().max(40).optional().nullable(),
  paid_at: z.string().max(80).optional().nullable(),
  expired_at: z.string().max(80).optional().nullable(),
  is_sandbox: z.boolean().optional(),
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Webhook SennPayy API v1 (`invoice.paid` & `invoice.expired`).
 *
 * Kontrak keamanan:
 * 1. Batas payload 64 KiB sebelum membaca/parse.
 * 2. Verifikasi HMAC-SHA256 atas byte mentah `${timestamp}.${rawBody}` (`timingSafeEqual`)
 *    dengan toleransi waktu 300 detik.
 * 3. Deduplikasi menggunakan `x-sennpayy-delivery-id` pada `payment_events`.
 * 4. Callback hanya pemicu: pelunasan WAJIB dikonfirmasi ulang server-to-server via
 *    `GET /api/v1/invoices/:id` (fail-closed -> balas 503 bila query gagal agar SennPayy retry).
 */
export const Route = createFileRoute("/api/public/payments/webhook/sennpayy")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const sp = await import("@/lib/sennpayy.server");
        const cfg = await sp.loadSennpayyConfig();
        if (!cfg || !cfg.webhookSecret) {
          return json({ ok: false, error: "not configured" }, 503);
        }

        const declared = Number(request.headers.get("content-length") ?? "0");
        if (Number.isFinite(declared) && declared > 64 * 1024) {
          return json({ ok: false, error: "payload too large" }, 413);
        }

        const rawBuf = Buffer.from(await request.arrayBuffer());
        if (rawBuf.byteLength > 64 * 1024) {
          return json({ ok: false, error: "payload too large" }, 413);
        }

        const sigHeader = request.headers.get("x-sennpayy-signature");
        const tsHeader = request.headers.get("x-sennpayy-timestamp");
        const deliveryId = request.headers.get("x-sennpayy-delivery-id")?.trim() ?? "";

        const verified = sp.verifySennpayyWebhookSignature({
          rawBody: rawBuf,
          signature: sigHeader,
          timestamp: tsHeader,
          secret: cfg.webhookSecret,
        });

        if (!verified.ok) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_webhook_signature",
            severity: verified.reason === "stale_timestamp" ? "MEDIUM" : "HIGH",
            category:
              verified.reason === "stale_timestamp" ? "suspicious_activity" : "security_violation",
            endpoint: "/api/public/payments/webhook/sennpayy",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode:
              verified.reason === "stale_timestamp"
                ? "SENNPAYY_STALE_TIMESTAMP"
                : "SENNPAYY_INVALID_SIGNATURE",
            sourceSystem: "webhook",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
          });
          return json({ ok: false, error: "invalid signature" }, 401);
        }

        let rawJson: unknown;
        try {
          rawJson = JSON.parse(rawBuf.toString("utf8"));
        } catch {
          return json({ ok: false, error: "invalid json" }, 400);
        }

        const parsedRes = webhookPayloadSchema.safeParse(rawJson);
        if (!parsedRes.success) {
          return json({ ok: false, error: "invalid payload" }, 400);
        }
        const ev = parsedRes.data;
        const payloadHash = sp.sha256Hex(rawBuf);
        const eventId = deliveryId
          ? `whd:${deliveryId}`
          : `${ev.invoice_id}:${ev.event}:${payloadHash.slice(0, 16)}`;

        const details = {
          amount: ev.amount,
          currency: "IDR",
          providerTransactionId: ev.invoice_id,
          paymentStatus: ev.status,
          eventAt: ev.paid_at ?? ev.expired_at ?? new Date(verified.timestamp * 1000).toISOString(),
          metadata: {
            deliveryId: deliveryId || null,
            externalId: ev.external_id,
            merchantCode: ev.merchant_code ?? null,
            sennpayyProvider: ev.provider ?? null,
            payableAmount: ev.payable_amount ?? null,
            feeAmount: ev.fee_amount ?? null,
            uniqueCode: ev.unique_code ?? null,
            isSandbox: ev.is_sandbox === true,
          },
        };

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // 1) Cari pembayaran pesanan (`payments`).
        const { data: byInvoice } = await supabaseAdmin
          .from("payments")
          .select(
            "id, payment_number, status, provider, expected_amount, qr_reference, external_transaction_id",
          )
          .eq("provider", "sennpayy")
          .eq("external_transaction_id", ev.invoice_id)
          .maybeSingle();

        const paymentNumber = sp.paymentNumberFromSennpayyExternalId(ev.external_id);
        const { data: byPayNumber } =
          byInvoice || !paymentNumber
            ? { data: null }
            : await supabaseAdmin
                .from("payments")
                .select(
                  "id, payment_number, status, provider, expected_amount, qr_reference, external_transaction_id",
                )
                .eq("payment_number", paymentNumber)
                .maybeSingle();

        const payment = byInvoice ?? byPayNumber;

        // 2) Bila bukan pembayaran pesanan, cek jalur Top-Up Saldo (`credit_topups`).
        if (!payment) {
          const { data: byTopupInvoice } = await supabaseAdmin
            .from("credit_topups")
            .select("id, topup_number, status, amount, provider_payment_id, qr_reference")
            .eq("provider", "sennpayy")
            .eq("provider_payment_id", ev.invoice_id)
            .maybeSingle();

          const topupNumber = sp.topupNumberFromSennpayyExternalId(ev.external_id);
          const { data: byTopupNumber } =
            byTopupInvoice || !topupNumber
              ? { data: null }
              : await supabaseAdmin
                  .from("credit_topups")
                  .select("id, topup_number, status, amount, provider_payment_id, qr_reference")
                  .eq("topup_number", topupNumber)
                  .maybeSingle();

          const topup = byTopupInvoice ?? byTopupNumber;

          const recorded = await sp.recordSennpayyEvent({
            eventId,
            paymentId: null,
            eventType: ev.event,
            signatureValid: true,
            payloadHash,
            status: topup ? "received" : "failed",
            error: topup ? undefined : "payment or topup not found",
            details,
          });
          if (!topup) return json({ ok: true, ignored: true });
          if (recorded === "duplicate") {
            const { data: prevEv } = await supabaseAdmin
              .from("payment_events")
              .select("processing_status, created_at")
              .eq("provider", "sennpayy")
              .eq("external_event_id", eventId.slice(0, 200))
              .maybeSingle();
            const staleReceived =
              prevEv?.processing_status === "received" &&
              Boolean(prevEv.created_at) &&
              Date.now() - new Date(String(prevEv.created_at)).getTime() > 60_000;
            if (prevEv?.processing_status !== "failed" && !staleReceived) {
              return json({ ok: true, duplicate: true });
            }
          }
          if (topup.status === "paid") {
            return json({ ok: true, duplicate: true });
          }

          if (ev.event === "invoice.expired") {
            await sp.updateSennpayyEvent(eventId, { status: "processed" });
            return json({ ok: true });
          }
          if (ev.event !== "invoice.paid") {
            await sp.updateSennpayyEvent(eventId, {
              status: "rejected",
              error: `ignored event ${ev.event}`,
            });
            return json({ ok: true });
          }

          const outcome = await sp.verifyAndSettleSennpayyTopup(cfg, topup, {
            webhookIsSandbox: ev.is_sandbox === true,
          });
          await sp.updateSennpayyEvent(eventId, {
            status:
              outcome.status === "paid"
                ? "processed"
                : outcome.status === "failed"
                  ? "rejected"
                  : outcome.status === "pending" || outcome.status === "under_review"
                    ? "received"
                    : "failed",
            error: outcome.status === "paid" ? null : (outcome.reason ?? outcome.status),
          });
          // Fail-closed: bila query status sementara gagal, balas 503 agar SennPayy retry.
          if (outcome.status === "error") {
            return json({ ok: false, error: "verification retry required" }, 503);
          }
          return json({ ok: true });
        }

        // 3) Penanganan event pembayaran pesanan.
        const recorded = await sp.recordSennpayyEvent({
          eventId,
          paymentId: payment.id,
          eventType: ev.event,
          signatureValid: true,
          payloadHash,
          status: "received",
          details,
        });
        if (recorded === "duplicate") {
          const { data: prevEv } = await supabaseAdmin
            .from("payment_events")
            .select("processing_status, created_at")
            .eq("provider", "sennpayy")
            .eq("external_event_id", eventId.slice(0, 200))
            .maybeSingle();
          const staleReceived =
            prevEv?.processing_status === "received" &&
            Boolean(prevEv.created_at) &&
            Date.now() - new Date(String(prevEv.created_at)).getTime() > 60_000;
          if (prevEv?.processing_status !== "failed" && !staleReceived) {
            return json({ ok: true, duplicate: true });
          }
        }
        if (payment.status === "paid") {
          const isConflict =
            payment.provider !== "sennpayy" ||
            (Boolean(payment.external_transaction_id) &&
              payment.external_transaction_id !== ev.invoice_id);
          if (isConflict && ev.event === "invoice.paid") {
            const verifyConflict = await sp.getSennpayyInvoice(cfg, ev.invoice_id);
            if (verifyConflict.ok && verifyConflict.invoice.status === "paid") {
              const { createLatePaymentReconciliationTask } = await import(
                "@/lib/payment-reconciliation.server"
              );
              await createLatePaymentReconciliationTask({
                sourceType: "payment",
                sourceId: payment.id,
                referenceNumber: payment.payment_number,
                provider: "sennpayy",
                amount: verifyConflict.invoice.amount,
                reason: `DOUBLE_PAYMENT_CONFLICT (sudah lunas via ${payment.provider})`,
                providerRef: verifyConflict.invoice.id,
              });
              await sp.updateSennpayyEvent(eventId, {
                status: "failed",
                error: `double payment conflict with provider ${payment.provider}`,
              });
            }
          }
          return json({ ok: true, duplicate: true });
        }

        if (ev.event === "invoice.expired") {
          await sp.updateSennpayyEvent(eventId, { status: "processed" });
          return json({ ok: true });
        }
        if (ev.event !== "invoice.paid") {
          await sp.updateSennpayyEvent(eventId, {
            status: "rejected",
            error: `ignored event ${ev.event}`,
          });
          return json({ ok: true });
        }

        const outcome = await sp.verifyAndSettleSennpayyOrder(cfg, payment, {
          preferredInvoiceId: ev.invoice_id,
          webhookIsSandbox: ev.is_sandbox === true,
        });

        await sp.updateSennpayyEvent(eventId, {
          status:
            outcome.status === "paid"
              ? "processed"
              : outcome.status === "failed"
                ? "rejected"
                : outcome.status === "pending" || outcome.status === "under_review"
                  ? "received"
                  : "failed",
          error: outcome.status === "paid" ? null : (outcome.reason ?? outcome.status),
        });

        if (outcome.status === "error" && outcome.reason === "query failed") {
          return json({ ok: false, error: "verification retry required" }, 503);
        }

        return json({ ok: true });
      },
    },
  },
});
