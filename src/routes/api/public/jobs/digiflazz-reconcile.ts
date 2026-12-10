import { createFileRoute } from "@tanstack/react-router";

/**
 * Cron worker rekonsiliasi fallback Digiflazz (`POST /api/public/jobs/digiflazz-reconcile`).
 * Dipanggil oleh systemd timer VPS memakai token `JOBS_CRON_TOKEN` (`timingSafeEqual`).
 */
export const Route = createFileRoute("/api/public/jobs/digiflazz-reconcile")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authorizeInternalCronRequest } = await import("@/lib/cron-auth.server");
        if (!authorizeInternalCronRequest(request)) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_internal_job_token",
            severity: "HIGH",
            category: "security_violation",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
            endpoint: "/api/public/jobs/digiflazz-reconcile",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
          });
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        try {
          const { allowDigiflazzRateLimit, runDigiflazzReconcileTick } =
            await import("@/lib/digiflazz-runtime.server");
          if (!(await allowDigiflazzRateLimit("worker"))) {
            return Response.json({ result: "throttled" });
          }
          const result = await runDigiflazzReconcileTick(10);
          return Response.json({ result });
        } catch {
          return Response.json({ error: "Digiflazz reconcile job unavailable" }, { status: 503 });
        }
      },
    },
  },
});
