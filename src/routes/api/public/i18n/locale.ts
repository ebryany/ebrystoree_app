import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  SUPPORTED_LANGUAGES,
  normalizeLanguageCode,
} from "@/lib/i18n-catalog";
import {
  buildVisitorLangCookieHeader,
  resolveRequestVisitorLocale,
} from "@/lib/i18n-translate.server";

function json(body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
      ...extraHeaders,
    },
  });
}

const setLocaleSchema = z
  .object({
    lang: z.string().trim().min(2).max(24),
  })
  .strict();

function isSecureRequest(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim().toLowerCase() === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return true;
  }
}

/**
 * Deteksi bahasa otomatis berdasarkan lokasi Cloudflare (`CF-IPCountry`),
 * `Accept-Language`, dan cookie override manual `ebry_lang`.
 */
export const Route = createFileRoute("/api/public/i18n/locale")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const resolved = resolveRequestVisitorLocale(request);
        return json({
          ok: true,
          ...resolved,
          supportedCount: SUPPORTED_LANGUAGES.length,
        });
      },
      POST: async ({ request }) => {
        let parsedBody: { lang: string };
        try {
          const raw = await request.json();
          parsedBody = setLocaleSchema.parse(raw);
        } catch {
          return json({ ok: false, error: "Payload bahasa tidak valid." }, 400);
        }

        const isAuto = parsedBody.lang.toLowerCase() === "auto";
        const normalized = isAuto ? "auto" : normalizeLanguageCode(parsedBody.lang);
        if (!normalized) {
          return json({ ok: false, error: "Kode bahasa tidak didukung." }, 400);
        }

        const cookieHeader = buildVisitorLangCookieHeader(normalized, isSecureRequest(request));
        const simulated = new Request(request.url, {
          headers: new Headers([
            ...Array.from(request.headers.entries()).filter(
              ([k]) => k.toLowerCase() !== "cookie",
            ),
            ["cookie", `ebry_lang=${encodeURIComponent(normalized)}`],
          ]),
        });
        const resolved = resolveRequestVisitorLocale(simulated);
        return json({ ok: true, ...resolved }, 200, { "set-cookie": cookieHeader });
      },
    },
  },
});
