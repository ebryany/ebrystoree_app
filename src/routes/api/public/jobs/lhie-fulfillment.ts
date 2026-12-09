import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/jobs/lhie-fulfillment")({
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
            endpoint: "/api/public/jobs/lhie-fulfillment",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
          });
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const { allowLhieRequest, configuredLhieClient, runLhieTick } =
            await import("@/lib/lhie-runtime.server");
          const client = await configuredLhieClient();
          if (!client) return Response.json({ result: "disabled" });
          if (!(await allowLhieRequest("worker"))) return Response.json({ result: "throttled" });
          return Response.json({ result: await runLhieTick(client) });
        } catch {
          return Response.json({ error: "Lhie job unavailable" }, { status: 503 });
        }
      },
    },
  },
});
