import { createFileRoute } from "@tanstack/react-router";
import { authorizeInternalCronRequest } from "@/lib/cron-auth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Job rekonsiliasi ShopeePay QRIS Mutasi (polling cadangan saat pembeli menutup halaman).
 * Memisahkan tagihan aktif dan terminal agar bebas head-of-line starvation.
 */
export const Route = createFileRoute("/api/public/jobs/shopeepay-qris-reconcile")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeInternalCronRequest(request, process.env["JOBS_CRON_TOKEN"])) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_internal_job_token",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/jobs/shopeepay-qris-reconcile",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
          });
          return json({ ok: false, error: "unauthorized" }, 401);
        }

        const sq = await import("@/lib/shopeepay-qris.server");
        const cfg = await sq.loadShopeepayQrisConfig();
        if (!cfg || !cfg.enabled || !cfg.apiKey) {
          return json({ ok: true, skipped: "shopeepay_qris disabled" });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const sinceActive = new Date(Date.now() - 4 * 3600_000).toISOString();
        const sinceTerminal = new Date(Date.now() - 2 * 3600_000).toISOString();

        const [
          { data: activePayments, error: activePayErr },
          { data: terminalPayments, error: termPayErr },
          { data: activeTopups, error: activeTopupErr },
          { data: terminalTopups, error: termTopupErr },
        ] = await Promise.all([
          supabaseAdmin
            .from("payments")
            .select(
              "id, order_id, payment_number, status, expected_amount, qr_reference, external_transaction_id",
            )
            .eq("provider", "shopeepay_qris")
            .in("status", ["waiting_payment", "pending", "waiting_verification"])
            .gte("created_at", sinceActive)
            .order("updated_at", { ascending: true })
            .limit(4),
          supabaseAdmin
            .from("payments")
            .select(
              "id, order_id, payment_number, status, expected_amount, qr_reference, external_transaction_id",
            )
            .eq("provider", "shopeepay_qris")
            .in("status", ["expired", "cancelled"])
            .gte("updated_at", sinceTerminal)
            .order("updated_at", { ascending: false })
            .limit(2),
          supabaseAdmin
            .from("credit_topups")
            .select("id, topup_number, status, amount, provider_payment_id, qr_reference")
            .eq("provider", "shopeepay_qris")
            .eq("status", "waiting_payment")
            .gte("created_at", sinceActive)
            .order("updated_at", { ascending: true })
            .limit(3),
          supabaseAdmin
            .from("credit_topups")
            .select("id, topup_number, status, amount, provider_payment_id, qr_reference")
            .eq("provider", "shopeepay_qris")
            .in("status", ["expired", "cancelled"])
            .gte("updated_at", sinceTerminal)
            .order("updated_at", { ascending: false })
            .limit(1),
        ]);

        if (activePayErr || termPayErr || activeTopupErr || termTopupErr) {
          return json({ ok: false, error: "query failed" }, 500);
        }

        const summary = {
          ordersChecked: 0,
          ordersPaid: 0,
          topupsChecked: 0,
          topupsPaid: 0,
          underReview: 0,
          errors: 0,
        };

        let budget = 6;
        for (const payment of [...(activePayments ?? []), ...(terminalPayments ?? [])]) {
          if (budget <= 0) break;
          budget -= 1;
          summary.ordersChecked += 1;
          const outcome = await sq.verifyAndSettleShopeepayQrisOrder(cfg, payment as any);
          if (outcome.status === "paid") summary.ordersPaid += 1;
          else if (outcome.status === "under_review") summary.underReview += 1;
          else if (outcome.status === "failed") summary.errors += 1;
        }

        for (const topup of [...(activeTopups ?? []), ...(terminalTopups ?? [])]) {
          if (budget <= 0) break;
          budget -= 1;
          summary.topupsChecked += 1;
          const outcome = await sq.verifyAndSettleShopeepayQrisTopup(cfg, topup as any);
          if (outcome.status === "paid") summary.topupsPaid += 1;
          else if (outcome.status === "under_review") summary.underReview += 1;
          else if (outcome.status === "failed") summary.errors += 1;
        }

        return json({ ok: true, ...summary });
      },
    },
  },
});
