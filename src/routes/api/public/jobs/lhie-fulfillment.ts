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
