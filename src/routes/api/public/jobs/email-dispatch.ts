import { createFileRoute } from "@tanstack/react-router";
import { authorizeInternalCronRequest } from "@/lib/cron-auth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Cron email transaksional.
 *
 * Dua tugas dalam satu pemanggilan:
 * 1. Kirim email untuk event yang belum pernah dikirim (jaring pengaman bila
 *    pemicu langsung terlewat, mis. server restart saat transaksi).
 * 2. Kirim ulang yang gagal, maksimal 3 percobaan.
 *
 * Aman dipanggil berkali-kali: idempotensi dijaga `email_dispatch_log`.
 */
export const Route = createFileRoute("/api/public/jobs/email-dispatch")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeInternalCronRequest(request)) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_internal_job_token",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/jobs/email-dispatch",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
          });
          return json({ error: "unauthorized" }, 401);
        }

        const { dispatchEmails, retryFailedEmails } = await import("@/lib/email-dispatch.server");
        const sent = await dispatchEmails();
        const retried = await retryFailedEmails();

        return json({ ok: true, ...sent, retried: retried.retried });
      },
    },
  },
});
