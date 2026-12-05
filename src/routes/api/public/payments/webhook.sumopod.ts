import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const bodySchema = z.object({
  event_type: z.string().min(1).max(60),
  data: z.object({
    payment_id: z.string().min(1).max(120),
    order_id: z.string().min(1).max(160),
    amount: z.number(),
    status: z.string().max(40).optional().nullable(),
    payment_method: z.string().max(40).optional().nullable(),
    completed_at: z.string().max(60).optional().nullable(),
  }),
});

const envelopeSchema = z.object({
  event_type: z.string().min(1).max(60),
});

export const Route = createFileRoute("/api/public/payments/webhook/sumopod")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const sumopod = await import("@/lib/sumopod.server");
        const cfg = sumopod.sumopodConfig();
        if (!cfg) return new Response("not configured", { status: 503 });

        // Batas ukuran body sebelum membaca: webhook tidak pernah sebesar ini,
        // dan membaca tanpa batas membuka jalan konsumsi memori.
        const declared = Number(request.headers.get("content-length") ?? "0");
        if (Number.isFinite(declared) && declared > 64 * 1024) {
          return new Response("payload too large", { status: 413 });
        }
        const raw = await request.text();
        if (raw.length > 64 * 1024) {
          return new Response("payload too large", { status: 413 });
        }
        if (!(await sumopod.verifyWebhook(raw, request.headers))) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_webhook_signature",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/payments/webhook/sumopod",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "SUMOPOD_INVALID_SIGNATURE",
            sourceSystem: "webhook",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
          });
          return new Response("invalid signature", { status: 401 });
        }

        let payload: unknown;
        try {
          payload = JSON.parse(raw);
        } catch {
          return new Response("invalid payload", { status: 400 });
        }

        const envelope = envelopeSchema.safeParse(payload);
        if (!envelope.success) {
          return new Response("invalid payload", { status: 400 });
        }

        // Tombol "Save & Test" SumoPod mengirim envelope uji tanpa data pembayaran.
        // Setelah autentikasi webhook lolos, cukup balas sukses dan jangan menyentuh transaksi.
        if (envelope.data.event_type === "payment.test") {
          return new Response("ok", { status: 200 });
        }

        const result = bodySchema.safeParse(payload);
        if (!result.success) {
          return new Response("invalid payload", { status: 400 });
        }
        const parsed: z.infer<typeof bodySchema> = result.data;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: byProvider } = await supabaseAdmin
          .from("payments")
          .select("id, order_id, status, provider, external_transaction_id, expected_amount, payment_number")
          .eq("external_transaction_id", parsed.data.payment_id)
          .maybeSingle();

        // Fallback: cocokkan lewat nomor pembayaran (order_id provider bisa bersufiks).
        const paymentNumber = parsed.data.order_id.split("-").slice(0, 3).join("-");
        const { data: byNumber } = byProvider
          ? { data: null }
          : await supabaseAdmin
              .from("payments")
              .select(
                "id, order_id, status, provider, external_transaction_id, expected_amount, payment_number",
              )
              .eq("payment_number", paymentNumber)
              .maybeSingle();

        const payment = byProvider ?? byNumber;

        // Jalur kedua: top-up saldo (tidak memakai tabel payments/orders).
        if (!payment) {
          const topupHandled = await handleTopupEvent(parsed, raw);
          if (topupHandled === "unavailable") {
            return new Response("upstream unavailable", { status: 503 });
          }
          if (topupHandled === "handled") return new Response("ok");
        }

        const eventId = `${parsed.data.payment_id}:${parsed.event_type}`;
        const payloadHash = await hashPayload(raw);

        async function logEvent(status: EventStatus, error?: string) {
          await insertEvent({
            external_event_id: eventId,
            payment_id: payment?.id ?? null,
            event_type: parsed.event_type,
            payload_hash: payloadHash,
            processing_status: status,
            error: error ?? null,
          });
        }

        if (parsed.event_type !== "payment.completed") {
          await logEvent("rejected", `ignored event ${parsed.event_type}`);
          return new Response("ok");
        }
        if (!payment) {
          await logEvent("failed", "payment not found");
          return new Response("ok");
        }
        if (payment.status === "paid") {
          const isConflict =
            payment.provider !== "sumopod" ||
            (Boolean(payment.external_transaction_id) &&
              payment.external_transaction_id !== parsed.data.payment_id);
          if (isConflict) {
            const detailConflict = await sumopod.getPaymentStatus(cfg, parsed.data.payment_id);
            const eff = detailConflict?.status?.toLowerCase() ?? "";
            if (["completed", "paid", "success", "settled"].includes(eff)) {
              const verifiedAmt =
                Number.isFinite(detailConflict?.amount) && (detailConflict?.amount ?? 0) > 0
                  ? Math.trunc(detailConflict!.amount)
                  : Math.trunc(Number(parsed.data.amount) || 0);
              const { createLatePaymentReconciliationTask } = await import(
                "@/lib/payment-reconciliation.server"
              );
              await createLatePaymentReconciliationTask({
                sourceType: "payment",
                sourceId: payment.id,
                referenceNumber: payment.payment_number,
                provider: "sumopod",
                amount: verifiedAmt,
                reason: `DOUBLE_PAYMENT_CONFLICT (sudah lunas via ${payment.provider})`,
                providerRef: parsed.data.payment_id,
              });
              await logEvent("failed", `double payment conflict with provider ${payment.provider}`);
              return new Response("ok");
            }
          }
          await logEvent("duplicate", "already settled");
          return new Response("ok");
        }
        const paidAmount = Number(parsed.data.amount);
        const expectedAmount = Number(payment.expected_amount);
        if (!Number.isFinite(paidAmount) || paidAmount < expectedAmount) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "webhook_amount_mismatch",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/payments/webhook.sumopod",
            httpMethod: "POST",
            statusCode: 400,
            reasonCode: "SUMOPOD_AMOUNT_MISMATCH",
            sourceSystem: "webhook",
            metadata: { paymentId: payment.id, expectedAmount, paidAmount },
          });
          await logEvent("failed", "amount mismatch");
          return new Response("ok");
        }

        const detail = await sumopod.getPaymentStatus(cfg, parsed.data.payment_id);
        // SEC-09: Fail-closed bila verifikasi server-to-server SumoPod gagal/null
        if (!detail || !detail.status) {
          await logEvent("failed", "upstream status verification unavailable");
          return new Response("upstream unavailable", { status: 503 });
        }
        const effectiveStatus = detail.status.toLowerCase();
        const ok = ["completed", "paid", "success", "settled"].includes(effectiveStatus);
        if (!ok) {
          await logEvent("failed", "unverified status");
          return new Response("ok");
        }

        const verifiedAmount =
          Number.isFinite(detail.amount) && detail.amount > 0
            ? Math.trunc(detail.amount)
            : Math.trunc(paidAmount);
        if (verifiedAmount < expectedAmount) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "webhook_amount_mismatch",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/payments/webhook.sumopod",
            httpMethod: "POST",
            statusCode: 400,
            reasonCode: "SUMOPOD_VERIFIED_AMOUNT_MISMATCH",
            sourceSystem: "webhook",
            metadata: { paymentId: payment.id, expectedAmount, verifiedAmount },
          });
          await logEvent("failed", "verified amount mismatch");
          return new Response("ok");
        }

        const settled = await sumopod.settleSumopodPayment(
          payment.id,
          parsed.data.payment_id,
          verifiedAmount,
        );
        await logEvent(settled.ok ? "processed" : "failed", settled.ok ? undefined : settled.error);

        if (!settled.ok && (settled.error.includes("ORDER_NOT_PAYABLE") || settled.error.includes("INVALID_STATE"))) {
          await supabaseAdmin
            .from("admin_tasks")
            .insert({
              task_type: "late_payment_reconciliation",
              source_type: "payment",
              source_id: payment.id,
              title: `Rekonsiliasi pembayaran terlambat ${payment.payment_number}`,
              description: `Dana QRIS Rp${verifiedAmount} masuk untuk tagihan ${payment.payment_number}, namun status tidak dapat dilunasi (${settled.error}). Periksa dan kembalikan ke saldo pembeli bila sah.`,
              priority: "urgent",
            })
            .then(({ error }) => {
              if (error && error.code !== "23505") {
                console.error("[sumopod] catat task rekonsiliasi gagal:", error.message);
              }
            });
        }

        if (settled.ok) {
          // Beritahu pemilik toko lewat Telegram bila pesanan jasa baru saja lunas.
          try {
            const { dispatchServiceOrderAlerts } = await import("@/lib/telegram.server");
            await dispatchServiceOrderAlerts();
          } catch (err) {
            console.error("[telegram] dispatch gagal:", err);
          }

          // Email transaksional. Kegagalan email tidak boleh menggagalkan webhook,
          // jadi hasilnya hanya dicatat; cron akan mengirim ulang yang gagal.
          try {
            const { dispatchEmails } = await import("@/lib/email-dispatch.server");
            await dispatchEmails(10);
          } catch (err) {
            console.error("[email] dispatch gagal:", err);
          }
          try {
            const { dispatchWhatsAppOrders } = await import("@/lib/wa-dispatch.server");
            await dispatchWhatsAppOrders(10);
          } catch (err) {
            console.error("[whatsapp] dispatch gagal:", err);
          }

          // Analitik konversi. Dicatat di SERVER, bukan dari klien: hanya server
          // yang tahu pembayaran benar-benar lunas, jadi angka konversi tidak bisa
          // dipalsukan oleh browser.
          try {
            const { recordServerEvent } = await import("@/lib/analytics.server");
            await recordServerEvent({
              event: "payment_success",
              path: `/pembayaran/${payment.id}`,
            });
          } catch (err) {
            console.error("[analytics] catat konversi gagal:", err);
          }
        }
        return new Response("ok");
      },
    },
  },
});

type ParsedWebhook = z.infer<typeof bodySchema>;

/** Nilai yang diizinkan CHECK payment_events.processing_status. */
type EventStatus = "received" | "processed" | "duplicate" | "rejected" | "failed";

async function hashPayload(raw: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

/**
 * Catat payment_events. Duplikat (UNIQUE provider + external_event_id) berarti
 * webhook dikirim ulang dan bukan error. Error lain dicatat ke log server agar
 * tidak hilang diam-diam; webhook tetap dibalas karena pelunasan sudah idempoten.
 */
async function insertEvent(row: {
  external_event_id: string;
  payment_id: string | null;
  event_type: string;
  payload_hash: string;
  processing_status: EventStatus;
  error: string | null;
}) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("payment_events").insert({
    provider: "sumopod",
    signature_valid: true,
    processed_at: new Date().toISOString(),
    ...row,
  });
  if (error?.code === "23505" && row.processing_status === "processed") {
    // Perbarui status jika retry pasca-503 akhirnya berhasil dilunasi.
    await supabaseAdmin
      .from("payment_events")
      .update({
        processing_status: "processed",
        error: null,
        processed_at: new Date().toISOString(),
      })
      .eq("provider", "sumopod")
      .eq("external_event_id", row.external_event_id);
  } else if (error && error.code !== "23505") {
    console.error("[sumopod] catat payment_events gagal:", error.code ?? "", error.message);
  }
}

/**
 * Jalur webhook untuk top-up saldo. Dipanggil hanya ketika event bukan milik
 * tabel `payments`. Idempoten: settle_credit_topup mengembalikan
 * already_settled pada event ganda; payment_events tetap mencatat tiap event
 * dengan external_event_id unik (provider + payment_id + event_type).
 *
 * Mengembalikan true bila event memang milik top-up (sudah ditangani).
 */
async function handleTopupEvent(
  parsed: ParsedWebhook,
  raw: string,
): Promise<"handled" | "unavailable" | "not_found"> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: byProviderId } = await supabaseAdmin
    .from("credit_topups")
    .select("id, status, amount, topup_number")
    .eq("provider_payment_id", parsed.data.payment_id)
    .maybeSingle();

  // Fallback: order_id provider bisa bersufiks waktu; nomor top-up TOP-YYYYMMDD-NNNNNN.
  const topupNumber = parsed.data.order_id.split("-").slice(0, 3).join("-");
  const { data: byNumber } = byProviderId
    ? { data: null }
    : await supabaseAdmin
        .from("credit_topups")
        .select("id, status, amount, topup_number")
        .eq("topup_number", topupNumber)
        .maybeSingle();

  const topup = byProviderId ?? byNumber;
  if (!topup) return "not_found";

  const eventId = `${parsed.data.payment_id}:${parsed.event_type}`;
  const payloadHash = await hashPayload(raw);
  async function logEvent(status: EventStatus, error?: string) {
    await insertEvent({
      external_event_id: eventId,
      payment_id: null,
      event_type: parsed.event_type,
      payload_hash: payloadHash,
      processing_status: status,
      error: error ?? null,
    });
  }

  if (parsed.event_type !== "payment.completed") {
    await logEvent("rejected", `ignored topup event ${parsed.event_type}`);
    return "handled";
  }
  if (topup.status === "paid") {
    await logEvent("duplicate", "topup already settled");
    return "handled";
  }
  const sumopod = await import("@/lib/sumopod.server");
  const cfg = sumopod.sumopodConfig();
  let verifiedAmount = Math.trunc(Number(parsed.data.amount));
  if (cfg) {
    const detail = await sumopod.getPaymentStatus(cfg, parsed.data.payment_id);
    // Fail-closed bila verifikasi server-to-server SumoPod gagal/null (sama seperti jalur order)
    if (!detail || !detail.status) {
      await logEvent("failed", "topup upstream status verification unavailable");
      return "unavailable";
    }
    const effectiveStatus = detail.status.toLowerCase();
    if (!["completed", "paid", "success", "settled"].includes(effectiveStatus)) {
      await logEvent("failed", "topup unverified status");
      return "handled";
    }
    if (Number.isFinite(detail.amount) && detail.amount > 0) {
      verifiedAmount = Math.trunc(detail.amount);
    }
  }

  if (topup.status !== "waiting_payment") {
    const { createLatePaymentReconciliationTask } = await import(
      "@/lib/payment-reconciliation.server"
    );
    await createLatePaymentReconciliationTask({
      sourceType: "credit_topup",
      sourceId: String(topup.id),
      referenceNumber: String(topup.topup_number),
      provider: "sumopod",
      amount: verifiedAmount,
      reason: `topup status ${topup.status}`,
      providerRef: parsed.data.payment_id,
    });
    await logEvent("failed", `topup status ${topup.status}`);
    return "handled";
  }

  if (!Number.isFinite(verifiedAmount) || verifiedAmount !== Number(topup.amount)) {
    await logEvent("failed", `topup verified amount mismatch (${verifiedAmount} vs ${topup.amount})`);
    return "handled";
  }

  const { settleCreditTopup } = await import("@/lib/credit-topup.server");
  const settled = await settleCreditTopup(
    String(topup.id),
    parsed.data.payment_id,
    verifiedAmount,
  );
  await logEvent(settled.ok ? "processed" : "failed", settled.ok ? undefined : settled.error);
  return "handled";
}
