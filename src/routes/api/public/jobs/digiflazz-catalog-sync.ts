import { createFileRoute } from "@tanstack/react-router";

/**
 * Cron worker Auto-Sync Katalog Digiflazz & cek deposit (`POST /api/public/jobs/digiflazz-catalog-sync`).
 * Dipanggil oleh systemd timer VPS tiap 20 menit memakai token `JOBS_CRON_TOKEN` (`timingSafeEqual`).
 */
export const Route = createFileRoute("/api/public/jobs/digiflazz-catalog-sync")({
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
            endpoint: "/api/public/jobs/digiflazz-catalog-sync",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
          });
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        try {
          const { syncDigiflazzPrepaidCatalog } = await import("@/lib/digiflazz-runtime.server");
          const result = await syncDigiflazzPrepaidCatalog(null, { source: "cron" });
          return Response.json({ result });
        } catch {
          return Response.json({ error: "Digiflazz catalog sync unavailable" }, { status: 503 });
        }
      },
    },
  },
});
