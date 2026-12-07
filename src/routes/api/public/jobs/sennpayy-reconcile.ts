import { createFileRoute } from "@tanstack/react-router";
import { authorizeInternalCronRequest } from "@/lib/cron-auth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Job rekonsiliasi SennPayy (cadangan webhook).
 * Memeriksa ulang tagihan pesanan (via `payment_events` 48 jam terakhir) dan
 * top-up saldo SennPayy yang masih `waiting_payment` lalu melunasi yang terkonfirmasi.
 */
export const Route = createFileRoute("/api/public/jobs/sennpayy-reconcile")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeInternalCronRequest(request, process.env["JOBS_CRON_TOKEN"])) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_internal_job_token",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/jobs/sennpayy-reconcile",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
          });
          return json({ ok: false, error: "unauthorized" }, 401);
        }

        const sp = await import("@/lib/sennpayy.server");
        const cfg = await sp.loadSennpayyConfig();
        if (!cfg || !cfg.apiKey) {
          return json({ ok: true, skipped: "sennpayy disabled" });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const since = new Date(Date.now() - 2 * 24 * 3600_000).toISOString();
        const sinceTerminal = new Date(Date.now() - 12 * 3600_000).toISOString();

        const [
          { data: issued, error: issuedError },
          { data: activeTopups, error: activeTopupErr },
          { data: terminalTopups, error: termTopupErr },
        ] = await Promise.all([
          supabaseAdmin
            .from("payment_events")
            .select("payment_id")
            .eq("provider", "sennpayy")
            .eq("event_type", "invoice.issued")
            .gte("created_at", since)
            .not("payment_id", "is", null)
            .limit(500),
          supabaseAdmin
            .from("credit_topups")
            .select("id, topup_number, status, amount, provider_payment_id, qr_reference")
            .eq("provider", "sennpayy")
            .eq("status", "waiting_payment")
            .gte("created_at", since)
            .order("updated_at", { ascending: true })
            .limit(15),
          supabaseAdmin
            .from("credit_topups")
            .select("id, topup_number, status, amount, provider_payment_id, qr_reference")
            .eq("provider", "sennpayy")
            .in("status", ["expired", "cancelled"])
            .gte("updated_at", sinceTerminal)
            .order("updated_at", { ascending: false })
            .limit(5),
        ]);

        if (issuedError || activeTopupErr || termTopupErr) {
          return json({ ok: false, error: "query failed" }, 500);
        }

        const topups = [...(activeTopups ?? []), ...(terminalTopups ?? [])];

        const summary = {
          ordersChecked: 0,
          ordersPaid: 0,
          topupsChecked: 0,
          topupsPaid: 0,
          rejected: 0,
          errors: 0,
        };

        const paymentIds = [...new Set((issued ?? []).map((r: any) => String(r.payment_id)))];
        if (paymentIds.length > 0) {
          const [
            { data: activePayments, error: activePayError },
            { data: terminalPayments, error: termPayError },
          ] = await Promise.all([
            supabaseAdmin
              .from("payments")
              .select(
                "id, payment_number, status, expected_amount, qr_reference, external_transaction_id",
              )
              .in("id", paymentIds.slice(0, 200))
              .in("status", ["waiting_payment", "pending", "waiting_verification"])
              .order("updated_at", { ascending: true })
              .limit(18),
            supabaseAdmin
              .from("payments")
              .select(
                "id, payment_number, status, expected_amount, qr_reference, external_transaction_id",
              )
              .in("id", paymentIds.slice(0, 200))
              .in("status", ["expired", "cancelled"])
              .gte("updated_at", sinceTerminal)
              .order("updated_at", { ascending: false })
              .limit(7),
          ]);
          if (activePayError || termPayError) return json({ ok: false, error: "query failed" }, 500);
          const payments = [...(activePayments ?? []), ...(terminalPayments ?? [])];

          for (const payment of payments ?? []) {
            summary.ordersChecked += 1;
            const outcome = await sp.verifyAndSettleSennpayyOrder(cfg, payment as any);
            if (outcome.status === "paid") summary.ordersPaid += 1;
            else if (outcome.status === "failed") summary.rejected += 1;
            else if (outcome.status === "error") summary.errors += 1;
          }
        }

        for (const topup of topups ?? []) {
          summary.topupsChecked += 1;
          const outcome = await sp.verifyAndSettleSennpayyTopup(cfg, topup as any);
          if (outcome.status === "paid") summary.topupsPaid += 1;
          else if (outcome.status === "failed") summary.rejected += 1;
          else if (outcome.status === "error") summary.errors += 1;
        }

        return json({ ok: true, ...summary });
      },
    },
  },
});
