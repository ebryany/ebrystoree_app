import { createFileRoute } from "@tanstack/react-router";

const VIDEO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
};

/**
 * Byte-range streaming proxy for Ebrystore Reels (`social-reels` private bucket).
 * Forwards HTTP `Range` headers so iOS Safari, Android, and desktop browsers
 * start playback instantaneously and support scrubbing (`206 Partial Content`).
 */
export const Route = createFileRoute("/api/public/social-reel/$")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const raw = (params as Record<string, string>)._splat ?? "";
        let path: string;
        try {
          path = decodeURIComponent(raw);
        } catch {
          return new Response("Not found", { status: 404 });
        }

        // Strict UUID-scoped path: <author_uuid>/<file_uuid>.(mp4|webm)
        if (
          !path ||
          path.includes("..") ||
          !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp4|webm)$/i.test(path)
        ) {
          return new Response("Not found", { status: 404 });
        }

        const ext = path.split(".").pop()!.toLowerCase();
        const fallbackMime = VIDEO_MIME[ext];
        if (!fallbackMime) return new Response("Not found", { status: 404 });

        const ip =
          request.headers.get("cf-connecting-ip") ??
          request.headers.get("x-real-ip") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "anon";
        const { enforceRateLimit } = await import("@/lib/rate-limit.server");
        const rl = await enforceRateLimit(`reel-media:${ip}`, "social.media_proxy");
        if (rl) {
          return new Response("Too many requests", {
            status: 429,
            headers: { "Cache-Control": "no-store", "Retry-After": "60" },
          });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // SEC-012 & SEC-013: Default-deny & fail-closed — hanya stream Reel yang terikat ke minimal
        // 1 kiriman aktif (`deleted_at IS NULL`) dan tidak pernah diturunkan moderasi (`moderated_at IS NULL`).
        const publicVideoUrl = `/api/public/social-reel/${path}`;
        const { data: linkedPosts, error: lookupErr } = await (supabaseAdmin as any)
          .from("social_posts")
          .select("id, deleted_at, moderated_at")
          .eq("video_url", publicVideoUrl)
          .limit(10);

        if (lookupErr) {
          return new Response("Service unavailable", {
            status: 503,
            headers: { "Cache-Control": "no-store" },
          });
        }

        const rows = Array.isArray(linkedPosts)
          ? (linkedPosts as Array<{ deleted_at?: string | null; moderated_at?: string | null }>)
          : [];
        const hasActivePost = rows.some((row) => !row.deleted_at);
        const wasModerated = rows.some((row) => Boolean(row.moderated_at));

        if (!hasActivePost || wasModerated) {
          if (rows.length > 0) {
            const { recordSecurityEvent } = await import("@/lib/security-event.server");
            await recordSecurityEvent({
              eventType: "teras_deleted_reel_probe",
              severity: "LOW",
              category: "suspicious_activity",
              endpoint: "/api/public/social-reel/$",
              httpMethod: "GET",
              statusCode: 404,
              reasonCode: wasModerated ? "REEL_MODERATED_BLOCKED" : "REEL_TAKEDOWN_BLOCKED",
              sourceSystem: "app_server",
            });
          }
          return new Response("Not found", {
            status: 404,
            headers: { "Cache-Control": "no-store" },
          });
        }

        const { data: signed, error } = await (supabaseAdmin as any).storage
          .from("social-reels")
          .createSignedUrl(path, 120);
        if (error || !signed?.signedUrl) {
          return new Response("Not found", { status: 404 });
        }

        const rangeHeader = request?.headers?.get("range");
        const timeoutSignal = AbortSignal.timeout(30_000);
        const signal =
          request?.signal && "any" in AbortSignal
            ? AbortSignal.any([request.signal, timeoutSignal])
            : request?.signal ?? timeoutSignal;
        const upstream = await fetch(signed.signedUrl, {
          headers: rangeHeader ? { Range: rangeHeader } : undefined,
          signal,
        });
        if (!upstream.ok && upstream.status !== 206) {
          return new Response("Not found", { status: 404 });
        }

        const headers = new Headers();
        // Selalu paksa fallbackMime otoritatif dari ekstensi tervalidasi (jangan percaya content-type upstream)
        headers.set("Content-Type", fallbackMime);
        headers.set("Accept-Ranges", "bytes");
        headers.set("Cache-Control", "private, max-age=30, must-revalidate");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Content-Security-Policy", "default-src 'none'; sandbox");

        const contentLength = upstream.headers.get("content-length");
        if (contentLength) headers.set("Content-Length", contentLength);
        const contentRange = upstream.headers.get("content-range");
        if (contentRange) headers.set("Content-Range", contentRange);

        return new Response(upstream.body, {
          status: upstream.status,
          headers,
        });
      },
    },
  },
});
