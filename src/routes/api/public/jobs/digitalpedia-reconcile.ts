import { createFileRoute } from "@tanstack/react-router";
import { authorizeInternalCronRequest } from "@/lib/cron-auth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Job rekonsiliasi DigitalPedia H2H QRIS (polling cadangan saat pembeli menutup halaman).
 *
 * DigitalPedia membatasi 10 request/menit dan cooldown 30 detik per `deposit_id`,
 * sehingga satu tick memproses maksimal 6 tagihan pending tertua dan selalu
 * melewati deposit yang masih dalam cooldown 30 detik.
 */
export const Route = createFileRoute("/api/public/jobs/digitalpedia-reconcile")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeInternalCronRequest(request, process.env["JOBS_CRON_TOKEN"])) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_internal_job_token",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/jobs/digitalpedia-reconcile",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
          });
          return json({ ok: false, error: "unauthorized" }, 401);
        }

        const dp = await import("@/lib/digitalpedia.server");
        const cfg = await dp.loadDigitalpediaConfig();
        if (!cfg || !cfg.apiKey) {
          return json({ ok: true, skipped: "digitalpedia disabled" });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const sinceActive = new Date(Date.now() - 24 * 3600_000).toISOString();
        const sinceTerminal = new Date(Date.now() - 6 * 3600_000).toISOString();

        // Kumpulkan juga payment_id yang pernah menerbitkan deposit DigitalPedia (termasuk saat pembeli pindah metode).
        const { data: issuedEvents } = await supabaseAdmin
          .from("payment_events")
          .select("payment_id")
          .eq("provider", "digitalpedia")
          .eq("event_type", "deposit.issued")
          .gte("created_at", sinceActive)
          .not("payment_id", "is", null)
          .limit(200);
        const issuedPaymentIds = [
          ...new Set((issuedEvents ?? []).map((r: any) => String(r.payment_id))),
        ];

        const [
          { data: activePayments, error: activePayErr },
          { data: issuedActivePayments, error: issuedPayErr },
          { data: terminalPayments, error: termPayErr },
          { data: activeTopups, error: activeTopupErr },
          { data: terminalTopups, error: termTopupErr },
        ] = await Promise.all([
          supabaseAdmin
            .from("payments")
            .select(
              "id, payment_number, status, expected_amount, qr_reference, external_transaction_id",
            )
            .eq("provider", "digitalpedia")
            .in("status", ["waiting_payment", "pending", "waiting_verification"])
            .gte("created_at", sinceActive)
            .order("updated_at", { ascending: true })
            .limit(4),
          issuedPaymentIds.length > 0
            ? supabaseAdmin
                .from("payments")
                .select(
                  "id, payment_number, status, expected_amount, qr_reference, external_transaction_id",
                )
                .in("id", issuedPaymentIds.slice(0, 100))
                .in("status", ["waiting_payment", "pending", "waiting_verification"])
                .order("updated_at", { ascending: true })
                .limit(4)
            : Promise.resolve({ data: [], error: null }),
          supabaseAdmin
            .from("payments")
            .select(
              "id, payment_number, status, expected_amount, qr_reference, external_transaction_id",
            )
            .eq("provider", "digitalpedia")
            .in("status", ["expired", "cancelled"])
            .gte("updated_at", sinceTerminal)
            .order("updated_at", { ascending: false })
            .limit(2),
          supabaseAdmin
            .from("credit_topups")
            .select("id, topup_number, status, amount, provider_payment_id, qr_reference")
            .eq("provider", "digitalpedia")
            .eq("status", "waiting_payment")
            .gte("created_at", sinceActive)
            .order("updated_at", { ascending: true })
            .limit(3),
          supabaseAdmin
            .from("credit_topups")
            .select("id, topup_number, status, amount, provider_payment_id, qr_reference")
            .eq("provider", "digitalpedia")
            .in("status", ["expired", "cancelled"])
            .gte("updated_at", sinceTerminal)
            .order("updated_at", { ascending: false })
            .limit(1),
        ]);

        if (activePayErr || issuedPayErr || termPayErr || activeTopupErr || termTopupErr) {
          return json({ ok: false, error: "query failed" }, 500);
        }

        // Prioritaskan tagihan aktif lebih dulu agar baris expired/cancelled tidak menumpuk di depan antrean.
        const paymentMap = new Map<string, any>();
        for (const p of [...(activePayments ?? []), ...(issuedActivePayments ?? []), ...(terminalPayments ?? [])]) {
          if (!paymentMap.has(String(p.id))) paymentMap.set(String(p.id), p);
        }
        const payments = [...paymentMap.values()];
        const topups = [...(activeTopups ?? []), ...(terminalTopups ?? [])];

        const summary = {
          ordersChecked: 0,
          ordersPaid: 0,
          topupsChecked: 0,
          topupsPaid: 0,
          rejected: 0,
          errors: 0,
        };

        let budget = 6;
        for (const payment of payments ?? []) {
          if (budget <= 0) break;
          budget -= 1;
          summary.ordersChecked += 1;
          const outcome = await dp.verifyAndSettleDigitalpediaOrder(cfg, payment as any);
          if (outcome.status === "paid") summary.ordersPaid += 1;
          else if (outcome.status === "failed") summary.rejected += 1;
          else if (outcome.status === "error") summary.errors += 1;
        }

        for (const topup of topups ?? []) {
          if (budget <= 0) break;
          budget -= 1;
          summary.topupsChecked += 1;
          const outcome = await dp.verifyAndSettleDigitalpediaTopup(cfg, topup as any);
          if (outcome.status === "paid") summary.topupsPaid += 1;
          else if (outcome.status === "failed") summary.rejected += 1;
          else if (outcome.status === "error") summary.errors += 1;
        }

        return json({ ok: true, ...summary });
      },
    },
  },
});
