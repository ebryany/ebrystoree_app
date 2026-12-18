import { createFileRoute } from "@tanstack/react-router";
import { authorizeInternalCronRequest } from "@/lib/cron-auth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "private, no-store" },
  });
}

/**
 * Job cron otomatis Smart Drip & Reply Detector untuk Studio Founder OS Outreach.
 * Fail-closed 401 bila header `Authorization: Bearer <JOBS_CRON_TOKEN>` tidak cocok.
 */
export const Route = createFileRoute("/api/public/jobs/studio-outreach-drip")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeInternalCronRequest(request, process.env["JOBS_CRON_TOKEN"])) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_internal_job_token",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/jobs/studio-outreach-drip",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
          });
          return json({ ok: false, error: "unauthorized" }, 401);
        }

        const pipelines = await import("@/lib/studio-founder-pipelines.server");
        const [replies, drip] = await Promise.all([
          pipelines.syncOutreachRepliesForCampaign(),
          pipelines.processOutreachDripTick({ maxSendThisTick: 2 }),
        ]);

        return json({
          ok: true,
          repliesDetected: replies.repliesDetected,
          suppressedOptOuts: replies.suppressedOptOuts,
          sentCount: drip.sentCount,
          draftedCount: drip.draftedCount,
          skippedReasons: drip.skippedReasons,
        });
      },
    },
  },
});
