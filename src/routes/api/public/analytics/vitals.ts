import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { clientIpFrom } from "@/lib/client-ip.server";
import { recordClientWebVital } from "@/lib/perf-telemetry.server";
import { readBoundedJson } from "./track";

/**
 * Endpoint RUM Core Web Vitals ringan (`/api/public/analytics/vitals`).
 * - Batas body 2 KB + validasi Zod `.strict()` + rate limit memori per IP (30 req/menit).
 * - Selalu balas `204 No Content` (`Cache-Control: no-store`) agar tidak mengganggu halaman
 *   dan tidak membocorkan sinyal ke pemindai.
 * - Menolak path portal internal (`/admin`, `/as`, `/see`).
 */

const MAX_VITALS_BYTES = 2 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 30;
const MAX_RATE_KEYS = 2000;

const ipWindow = new Map<string, { count: number; resetAt: number }>();

const vitalItemSchema = z
  .object({
    name: z.enum(["LCP", "INP", "CLS", "TTFB"]),
    value: z.number().finite().min(0).max(120_000),
    rating: z.enum(["good", "needs-improvement", "poor"]),
  })
  .strict();

export const webVitalsPayloadSchema = z
  .object({
    path: z.string().min(1).max(200),
    metrics: z.array(vitalItemSchema).min(1).max(4),
  })
  .strict();

function allowIp(ip: string): boolean {
  const now = Date.now();
  const entry = ipWindow.get(ip);
  if (!entry || entry.resetAt <= now) {
    if (ipWindow.size >= MAX_RATE_KEYS) {
      const oldest = ipWindow.keys().next().value;
      if (oldest !== undefined) ipWindow.delete(oldest);
    }
    ipWindow.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_MAX_REQ) return false;
  entry.count += 1;
  return true;
}

function isInternalPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return (
    lower === "/admin" ||
    lower.startsWith("/admin/") ||
    lower === "/as" ||
    lower.startsWith("/as/") ||
    lower === "/see" ||
    lower.startsWith("/see/")
  );
}

export const Route = createFileRoute("/api/public/analytics/vitals")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const noContent = () =>
          new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

        const ip = clientIpFrom((name) => request.headers.get(name)) ?? "unknown";
        if (!allowIp(ip)) return noContent();

        const raw = await readBoundedJson(request, MAX_VITALS_BYTES);
        if (!raw) return noContent();

        const parsed = webVitalsPayloadSchema.safeParse(raw);
        if (!parsed.success) return noContent();

        if (isInternalPortalPath(parsed.data.path)) return noContent();

        for (const item of parsed.data.metrics) {
          recordClientWebVital({
            metric: item.name,
            value: item.value,
            rating: item.rating,
            path: parsed.data.path,
          });
        }

        return noContent();
      },
    },
  },
});
