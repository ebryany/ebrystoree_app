import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  DEFAULT_SOURCE_LANG,
  normalizeLanguageCode,
} from "@/lib/i18n-catalog";
import { translateBatchToLanguage } from "@/lib/i18n-translate.server";
import { enforceRateLimit } from "@/lib/rate-limit.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
    },
  });
}

const translateBodySchema = z
  .object({
    lang: z.string().trim().min(2).max(24),
    texts: z.array(z.string().min(1).max(400)).min(1).max(40),
  })
  .strict();

function extractClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.slice(0, 64);
  const xff = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (xff) return xff.slice(0, 64);
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "anonymous";
}

/**
 * Endpoint batch terjemahan UI publik berbasis 9Router + Cache L1/L2 Valkey 30 hari.
 * Dilindungi Zod `.strict()`, allowlist kode bahasa, batas 40 teks/batch, dan rate limit fail-closed per IP.
 */
export const Route = createFileRoute("/api/public/i18n/translate")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const contentLen = Number(request.headers.get("content-length") ?? "0");
        if (Number.isFinite(contentLen) && contentLen > 24_576) {
          return json({ ok: false, error: "Payload terlalu besar." }, 413);
        }

        let payload: { lang: string; texts: string[] };
        try {
          const raw = await request.json();
          payload = translateBodySchema.parse(raw);
        } catch {
          return json({ ok: false, error: "Format permintaan terjemahan tidak valid." }, 400);
        }

        const lang = normalizeLanguageCode(payload.lang);
        if (!lang) {
          return json({ ok: false, error: "Bahasa tujuan tidak didukung." }, 400);
        }

        if (lang === DEFAULT_SOURCE_LANG) {
          const identity: Record<string, string> = {};
          for (const t of payload.texts) identity[t.trim()] = t.trim();
          return json({ ok: true, lang, translations: identity, cachedCount: payload.texts.length, aiCount: 0 });
        }

        const ip = extractClientIp(request);
        const limited = await enforceRateLimit(`i18n:${ip}`, "i18n.translate");
        if (limited) {
          return json(
            { ok: false, error: limited.error },
            limited.reason === "limited" ? 429 : 503,
          );
        }

        const result = await translateBatchToLanguage(lang, payload.texts);
        return json({
          ok: true,
          lang: result.lang,
          translations: result.translations,
          cachedCount: result.glossaryHits + result.cacheHits,
          aiCount: result.aiTranslated,
        });
      },
    },
  },
});
