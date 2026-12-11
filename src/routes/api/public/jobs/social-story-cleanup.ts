import { createFileRoute } from "@tanstack/react-router";
import { authorizeInternalCronRequest } from "@/lib/cron-auth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "Cache-Control": "no-store" },
  });
}

/**
 * Cron pembersihan media Story Teras kedaluwarsa (> 48 jam, non-highlight) & dihapus/termoderasi.
 * Dilindungi token cron `JOBS_CRON_TOKEN` fail-closed via `authorizeInternalCronRequest`.
 */
export const Route = createFileRoute("/api/public/jobs/social-story-cleanup")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeInternalCronRequest(request)) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_internal_job_token",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/jobs/social-story-cleanup",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "INVALID_JOBS_TOKEN",
            sourceSystem: "internal_job",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
          });
          return json({ error: "unauthorized" }, 401);
        }

        const startedAt = Date.now();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as any;
        const graceCutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();

        const { data: candidates, error: fetchErr } = await admin
          .from("social_stories")
          .select("id, media_path, poster_path")
          .eq("is_highlighted", false)
          .or(`expires_at.lt.${graceCutoff},deleted_at.not.is.null,moderated_at.not.is.null`)
          .not("media_path", "is", null)
          .limit(100);

        if (fetchErr) {
          return json({ ok: false, error: "Gagal mengambil kandidat pembersihan Story." }, 500);
        }

        const rows = (candidates ?? []) as Array<{
          id: string;
          media_path: string | null;
          poster_path: string | null;
        }>;
        const paths = rows.flatMap((r) =>
          [r.media_path, r.poster_path].filter(
            (p): p is string => typeof p === "string" && p.length > 0,
          ),
        );

        let removedFiles = 0;
        if (paths.length > 0) {
          const { data: removed, error: removeErr } = await admin.storage
            .from("social-stories")
            .remove(paths);
          if (removeErr) {
            return json({ ok: false, error: "Gagal menghapus berkas media Story dari storage." }, 500);
          }
          removedFiles = Array.isArray(removed) ? removed.length : paths.length;
        }

        const ids = rows.map((r) => r.id);
        if (ids.length > 0) {
          await admin
            .from("social_stories")
            .update({ media_path: null, poster_path: null })
            .in("id", ids);
        }

        // Catat eksekusi ke scheduled_job_runs bila tersedia
        await admin
          .from("scheduled_job_runs")
          .insert({
            job_name: "social_story_cleanup",
            status: "success",
            duration_ms: Date.now() - startedAt,
            details: { inspected: rows.length, removedFiles },
          })
          .catch(() => {});

        return json({
          ok: true,
          inspected: rows.length,
          removedFiles,
        });
      },
    },
  },
});
