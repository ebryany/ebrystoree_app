import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/jobs/lhie-fulfillment")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { timingSafeEqual } = await import("node:crypto");
        const expected = Buffer.from(process.env["JOBS_CRON_TOKEN"] ?? "");
        const provided = Buffer.from(
          request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? "",
        );
        if (
          !expected.length ||
          provided.length !== expected.length ||
          !timingSafeEqual(expected, provided)
        ) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "cron_unauthorized_attempt",
            severity: "HIGH",
            category: "access_denial",
            endpoint: "/api/public/jobs/lhie-fulfillment",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_CRON_TOKEN",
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
