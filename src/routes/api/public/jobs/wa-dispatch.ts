import { createFileRoute } from "@tanstack/react-router";
import { authorizeInternalCronRequest } from "@/lib/cron-auth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Cron internal pengiriman WhatsApp pesanan (jaring pengaman + retry gagal).
 * Dilindungi token cron `JOBS_CRON_TOKEN` fail-closed.
 */
export const Route = createFileRoute("/api/public/jobs/wa-dispatch")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeInternalCronRequest(request)) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_internal_job_token",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/jobs/wa-dispatch",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
          });
          return json({ error: "unauthorized" }, 401);
        }

        const { dispatchWhatsAppOrders, retryFailedWhatsApp } = await import(
          "@/lib/wa-dispatch.server"
        );
        const sent = await dispatchWhatsAppOrders(20);
        const retried = await retryFailedWhatsApp(10);

        return json({ ok: true, ...sent, retried: retried.retried, retrySent: retried.sent });
      },
    },
  },
});
