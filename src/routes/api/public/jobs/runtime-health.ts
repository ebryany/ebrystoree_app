import { createFileRoute } from "@tanstack/react-router";

/**
 * Endpoint internal pemantauan kesehatan Valkey cache, antrean BullMQ, Sentry, dan memori proses.
 * Fail-closed: wajib token `JOBS_CRON_TOKEN` (`timingSafeEqual`); tidak pernah membocorkan kredensial.
 */
export const Route = createFileRoute("/api/public/jobs/runtime-health")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { authorizeInternalCronRequest } = await import("@/lib/cron-auth.server");
        if (!authorizeInternalCronRequest(request)) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_internal_job_token",
            severity: "HIGH",
            category: "security_violation",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
            endpoint: "/api/public/jobs/runtime-health",
            httpMethod: "GET",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
          });
          return Response.json(
            { error: "Unauthorized" },
            { status: 401, headers: { "Cache-Control": "no-store" } },
          );
        }

        const [{ getRedisCacheHealth }, { getServerCacheStats }, { getJobQueueHealthSnapshot }, { getSentryStatus }] =
          await Promise.all([
            import("@/lib/redis.server"),
            import("@/lib/server-cache.server"),
            import("@/lib/job-queue.server"),
            import("@/lib/observability.server"),
          ]);

        const mem = process.memoryUsage();
        const queueHealth = await getJobQueueHealthSnapshot();

        return Response.json(
          {
            ok: true,
            service: process.env.EBRY_SERVICE_NAME || "ebrystore-web",
            uptimeSec: Math.round(process.uptime()),
            rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
            heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
            redisCache: getRedisCacheHealth(),
            serverCache: getServerCacheStats(),
            jobQueues: queueHealth,
            sentry: getSentryStatus(),
            timestamp: new Date().toISOString(),
          },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});
