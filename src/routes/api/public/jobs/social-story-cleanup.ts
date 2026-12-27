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

        // Ambil 2 kelompok kandidat: (1) Story non-highlight yang kedaluwarsa > 48 jam,
        // (2) Story apa pun (termasuk highlight) yang sudah dihapus atau dimoderasi.
        const [expiredRes, removedRes] = await Promise.all([
          admin
            .from("social_stories")
            .select("id, media_path, poster_path, deleted_at, moderated_at")
            .eq("is_highlighted", false)
            .lt("expires_at", graceCutoff)
            .not("media_path", "is", null)
            .limit(60),
          admin
            .from("social_stories")
            .select("id, media_path, poster_path, deleted_at, moderated_at")
            .or("deleted_at.not.is.null,moderated_at.not.is.null")
            .not("media_path", "is", null)
            .limit(60),
        ]);

        if (expiredRes.error || removedRes.error) {
          return json({ ok: false, error: "Gagal mengambil kandidat pembersihan Story." }, 500);
        }

        const dedup = new Map<
          string,
          { id: string; media_path: string | null; poster_path: string | null; deleted_at: string | null }
        >();
        for (const row of [...(expiredRes.data ?? []), ...(removedRes.data ?? [])]) {
          if (row?.id && !dedup.has(String(row.id))) {
            dedup.set(String(row.id), row);
          }
        }
        const rows = Array.from(dedup.values()).slice(0, 100);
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
        let dbUpdated = 0;
        if (ids.length > 0) {
          const nowIso = new Date().toISOString();
          const { error: updErr } = await admin
            .from("social_stories")
            .update({ media_path: null, poster_path: null, deleted_at: nowIso })
            .in("id", ids)
            .is("deleted_at", null);
          const { error: updAlreadyDelErr } = await admin
            .from("social_stories")
            .update({ media_path: null, poster_path: null })
            .in("id", ids)
            .not("deleted_at", "is", null);
          // Fallback bila migrasi pelonggaran CHECK social_stories_content_present belum diterapkan:
          // ubah story_type menjadi 'text' dengan teks kosong bertanda arsip hanya pada row yg sudah deleted_at
          if (updErr?.code === "23514" || updAlreadyDelErr?.code === "23514") {
            const { error: fallbackErr } = await admin
              .from("social_stories")
              .update({
                story_type: "text",
                text_content: "[media dibersihkan]",
                media_path: null,
                poster_path: null,
                deleted_at: nowIso,
              })
              .in("id", ids);
            if (!fallbackErr) dbUpdated = ids.length;
          } else if (!updErr && !updAlreadyDelErr) {
            dbUpdated = ids.length;
          }
        }

        // Catat eksekusi ke scheduled_job_runs (tanpa .catch() pada PostgrestBuilder!)
        try {
          await admin.from("scheduled_job_runs").insert({
            job_name: "social_story_cleanup",
            status: "success",
            duration_ms: Date.now() - startedAt,
            details: { inspected: rows.length, removedFiles, dbUpdated },
          });
        } catch {
          // Tabel log opsional
        }

        return json({
          ok: true,
          inspected: rows.length,
          removedFiles,
          dbUpdated,
        });
      },
    },
  },
});
