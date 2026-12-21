import { createFileRoute } from "@tanstack/react-router";
import { authorizeInternalCronRequest } from "@/lib/cron-auth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Job Otomatisasi Shift 24/7 AI Workforce (`POST /api/public/jobs/ai-staff-tick`):
 * 1. Mengevaluasi jadwal WIB (Shift Pagi 07:00-15:00, Siang 15:00-23:00, Malam 23:00-07:00).
 * 2. Melakukan Auto Clock-In/Out Karyawan AI + distilasi Handover Manifest saat pergantian shift.
 * 3. Memicu Watchdog Ops Raka-Ops bila ditemukan isu Digiflazz/QRIS/CS mendesak.
 */
export const Route = createFileRoute("/api/public/jobs/ai-staff-tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeInternalCronRequest(request, process.env["JOBS_CRON_TOKEN"])) {
          return json({ ok: false, error: "unauthorized" }, 401);
        }

        const { runAiShiftRotationTick } = await import("@/lib/staff/ai-workforce.server");
        const result = await runAiShiftRotationTick();
        return json(result, 200);
      },
    },
  },
});
