import { createFileRoute } from "@tanstack/react-router";

/**
 * Proxy media jasa: objek tetap privat di storage, hanya dilayani lewat rute ini
 * dengan validasi path yang ketat. Splat adalah path relatif di dalam bucket
 * service-media (tanpa prefiks bucket), sehingga URL tidak menggandakan nama bucket.
 */
const MEDIA_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  mp4: "video/mp4",
  webm: "video/webm",
};

export const Route = createFileRoute("/api/public/service-media/$")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const raw = (params as Record<string, string>)._splat ?? "";
        let relative: string;
        try {
          relative = decodeURIComponent(raw);
        } catch {
          return new Response("Not found", { status: 404 });
        }

        if (
          !relative ||
          relative.includes("..") ||
          relative.startsWith("service-media/") ||
          !/^[A-Za-z0-9/_.-]+\.(jpg|jpeg|png|webp|avif|mp4|webm)$/i.test(relative)
        ) {
          return new Response("Not found", { status: 404 });
        }

        const ext = relative.split(".").pop()!.toLowerCase();
        const contentType = MEDIA_MIME[ext];
        if (!contentType) return new Response("Not found", { status: 404 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as any;

        // SEC-013: Jangan layani media jasa berstatus draft/rejected/deleted ke publik.
        // Path media disimpan sebagai `service-media/<store_id>/<file>` atau URL `/api/public/service-media/<relative>`.
        const publicUrl = `/api/public/service-media/${relative}`;
        const firstSeg = relative.split("/")[0] ?? "";
        if (/^[0-9a-f-]{36}$/i.test(firstSeg)) {
          const { data: approvedSvcs, error: svcErr } = await admin
            .from("marketplace_services")
            .select("id, thumbnail_url, media_urls")
            .eq("store_id", firstSeg)
            .eq("status", "approved")
            .limit(100);
          if (svcErr) {
            return new Response("Service unavailable", {
              status: 503,
              headers: { "Cache-Control": "no-store" },
            });
          }
          const matched = (approvedSvcs ?? []).some((s: any) => {
            if (s.thumbnail_url === publicUrl) return true;
            if (Array.isArray(s.media_urls)) {
              return s.media_urls.some((m: any) => m === publicUrl || m?.url === publicUrl);
            }
            return false;
          });
          if (!matched) {
            return new Response("Not found", {
              status: 404,
              headers: { "Cache-Control": "no-store" },
            });
          }
        }

        const isRaster = contentType.startsWith("image/");

        // SEC-024: Untuk video (hingga 25 MB), gunakan HTTP Range streaming (bukan buffering penuh di RAM Node.js)
        if (!isRaster) {
          const { data: signed, error: signErr } = await admin.storage
            .from("service-media")
            .createSignedUrl(`service-media/${relative}`, 120);
          if (signErr || !signed?.signedUrl) return new Response("Not found", { status: 404 });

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
          headers.set("Content-Type", contentType);
          headers.set("Accept-Ranges", "bytes");
          headers.set("Cache-Control", "public, max-age=3600");
          headers.set("X-Content-Type-Options", "nosniff");
          headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
          const contentLength = upstream.headers.get("content-length");
          if (contentLength) headers.set("Content-Length", contentLength);
          const contentRange = upstream.headers.get("content-range");
          if (contentRange) headers.set("Content-Range", contentRange);
          return new Response(upstream.body, { status: upstream.status, headers });
        }

        const { data, error } = await supabaseAdmin.storage
          .from("service-media")
          .download(`service-media/${relative}`);
        if (error || !data) return new Response("Not found", { status: 404 });

        const rawBytes = await data.arrayBuffer();
        const result = await (
          await import("@/lib/image-optimize.server")
        ).optimizeRasterImage(rawBytes, contentType, request?.url);

        return new Response(result.body, {
          headers: {
            "Content-Type": result.contentType,
            "Cache-Control": result.fallback
              ? "public, max-age=60"
              : "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
          },
        });
      },
    },
  },
});
