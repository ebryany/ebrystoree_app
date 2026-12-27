import { createFileRoute } from "@tanstack/react-router";

const STORY_MEDIA_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  mp4: "video/mp4",
  webm: "video/webm",
};

/**
 * Proxy media Story Teras bersifat default-deny & fail-closed (`social-stories` private bucket):
 * - Hanya melayani Story yang aktif (`deleted_at IS NULL`, `moderated_at IS NULL`, `expires_at > now() OR is_highlighted`).
 * - Story dengan audiens `followers` / `close_friends` wajib token HMAC berumur 15 menit (`?exp=&sig=`).
 * - Foto dioptimasi lewat `optimizeRasterImage`, video di-stream via signed URL + HTTP Range (`206`).
 */
export const Route = createFileRoute("/api/public/social-story/$")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const raw = (params as Record<string, string>)._splat ?? "";
        let path: string;
        try {
          path = decodeURIComponent(raw);
        } catch {
          return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
        }

        // Strict UUID-scoped path: <author_uuid>/<file_uuid>.(jpg|jpeg|png|webp|avif|mp4|webm)
        if (
          !path ||
          path.includes("..") ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif|mp4|webm)$/i.test(
            path,
          )
        ) {
          return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
        }

        const ext = path.split(".").pop()!.toLowerCase();
        const contentType = STORY_MEDIA_MIME[ext];
        if (!contentType) {
          return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
        }

        const ip =
          request.headers.get("cf-connecting-ip") ??
          request.headers.get("x-real-ip") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "anon";
        const { enforceRateLimit } = await import("@/lib/rate-limit.server");
        const rl = await enforceRateLimit(`story-media:${ip}`, "social.media_proxy");
        if (rl) {
          return new Response("Too many requests", {
            status: 429,
            headers: { "Cache-Control": "no-store", "Retry-After": "60" },
          });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as any;

        const { data: story, error: lookupErr } = await admin
          .from("social_stories")
          .select("id, audience, expires_at, is_highlighted, deleted_at, moderated_at")
          .or(`media_path.eq.${path},poster_path.eq.${path}`)
          .limit(1)
          .maybeSingle();

        // Fail-closed saat DB error
        if (lookupErr) {
          return new Response("Service unavailable", {
            status: 503,
            headers: { "Cache-Control": "no-store" },
          });
        }

        if (!story) {
          return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
        }

        const isExpired = !story.is_highlighted && Date.parse(story.expires_at) <= Date.now();
        if (story.deleted_at || story.moderated_at || isExpired) {
          return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
        }

        // Audiens non-publik wajib tanda tangan HMAC jangka pendek
        if (story.audience !== "public") {
          const url = new URL(request.url);
          const { verifyStoryMediaToken } = await import("@/lib/story-media-token.server");
          const ok = verifyStoryMediaToken(
            path,
            story.id,
            url.searchParams.get("exp"),
            url.searchParams.get("sig"),
          );
          if (!ok) {
            return new Response("Not found", {
              status: 404,
              headers: { "Cache-Control": "no-store" },
            });
          }
        }

        const isRaster = contentType.startsWith("image/");

        // Video streaming lewat HTTP Range (hindari buffering penuh di RAM Node.js)
        if (!isRaster) {
          const { data: signed, error: signErr } = await admin.storage
            .from("social-stories")
            .createSignedUrl(path, 120);
          if (signErr || !signed?.signedUrl) {
            return new Response("Not found", {
              status: 404,
              headers: { "Cache-Control": "no-store" },
            });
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
            return new Response("Not found", {
              status: 404,
              headers: { "Cache-Control": "no-store" },
            });
          }

          const headers = new Headers();
          headers.set("Content-Type", contentType);
          headers.set("Accept-Ranges", "bytes");
          headers.set("Cache-Control", "private, max-age=30, must-revalidate");
          headers.set("X-Content-Type-Options", "nosniff");
          headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
          const contentLength = upstream.headers.get("content-length");
          if (contentLength) headers.set("Content-Length", contentLength);
          const contentRange = upstream.headers.get("content-range");
          if (contentRange) headers.set("Content-Range", contentRange);
          return new Response(upstream.body, { status: upstream.status, headers });
        }

        // Gambar raster dioptimasi lewat sharp
        const { data: blob, error: dlErr } = await admin.storage
          .from("social-stories")
          .download(path);
        if (dlErr || !blob) {
          return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
        }

        const rawBytes = await blob.arrayBuffer();
        const { optimizeRasterImage } = await import("@/lib/image-optimize.server");
        const result = await optimizeRasterImage(rawBytes, contentType, request?.url);

        return new Response(result.body, {
          headers: {
            "Content-Type": result.contentType,
            "Cache-Control": "private, max-age=30, must-revalidate",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
          },
        });
      },
    },
  },
});
