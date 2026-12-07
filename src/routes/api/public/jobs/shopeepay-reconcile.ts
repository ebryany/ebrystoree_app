import { createFileRoute } from "@tanstack/react-router";
import { authorizeInternalCronRequest } from "@/lib/cron-auth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Rekonsiliasi ShopeePay. Callback ShopeePay hanya dikirim sekali tanpa retry,
 * jadi job ini memeriksa ulang pembayaran ShopeePay yang belum lunas lewat
 * qr-mpm-query dan melunasi yang terkonfirmasi. Aman dijalankan berulang:
 * pelunasan idempoten di settle_gateway_payment.
 */
export const Route = createFileRoute("/api/public/jobs/shopeepay-reconcile")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeInternalCronRequest(request)) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_internal_job_token",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/jobs/shopeepay-reconcile",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
          });
          return json({ ok: false, error: "unauthorized" }, 401);
        }
        const sp = await import("@/lib/shopeepay.server");
        const cfg = sp.shopeepayConfig();
        if (!cfg) return json({ ok: true, skipped: "shopeepay disabled" });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // QR yang kedaluwarsa masih diperiksa 2 hari: pembayaran bisa tercatat terlambat.
        const since = new Date(Date.now() - 2 * 24 * 3600_000).toISOString();
        // Kandidat dari referensi yang pernah diterbitkan (payment_events), bukan
        // hanya payments.provider: pembeli bisa berpindah metode setelah QR terbit.
        const { data: issued, error: issuedError } = await supabaseAdmin
          .from("payment_events")
          .select("payment_id")
          .eq("provider", "shopeepay")
          .eq("event_type", "qr.issued")
          .gte("created_at", since)
          .not("payment_id", "is", null)
          .limit(500);
        if (issuedError) return json({ ok: false, error: "query failed" }, 500);
        const ids = [...new Set((issued ?? []).map((r: any) => String(r.payment_id)))];
        if (!ids.length) return json({ ok: true, checked: 0 });

        const sinceTerminal = new Date(Date.now() - 12 * 3600_000).toISOString();
        const [
          { data: activeData, error: activeError },
          { data: terminalData, error: terminalError },
        ] = await Promise.all([
          supabaseAdmin
            .from("payments")
            .select("id, payment_number, status, expected_amount, qr_reference")
            .in("id", ids.slice(0, 200))
            .in("status", ["waiting_payment", "pending", "processing", "waiting_verification"])
            .order("updated_at", { ascending: true })
            .limit(18),
          supabaseAdmin
            .from("payments")
            .select("id, payment_number, status, expected_amount, qr_reference")
            .in("id", ids.slice(0, 200))
            .in("status", ["expired", "cancelled"])
            .gte("updated_at", sinceTerminal)
            .order("updated_at", { ascending: false })
            .limit(7),
        ]);
        if (activeError || terminalError) return json({ ok: false, error: "query failed" }, 500);
        const data = [...(activeData ?? []), ...(terminalData ?? [])];

        const summary = { checked: 0, paid: 0, pending: 0, rejected: 0, errors: 0 };
        for (const payment of data ?? []) {
          summary.checked += 1;
          const outcome = await sp.verifyAndSettle(cfg, payment as any);
          if (outcome.status === "paid") summary.paid += 1;
          else if (outcome.status === "failed") summary.rejected += 1;
          else if (outcome.status === "error") summary.errors += 1;
          else summary.pending += 1;
        }
        return json({ ok: true, ...summary });
      },
    },
  },
});
