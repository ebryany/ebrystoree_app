/**
 * Observability & Error Tracking ringan untuk Mobile API (`api.ebrystore.my.id`).
 *
 * - Structured JSON logs siap pantau lewat journald / log shipper.
 * - Klien resmi Sentry Envelope HTTP v7 (0 dependensi tambahan, < 1 MB RSS, cocok untuk esbuild CJS
 *   dan batas `MemoryMax=256M`): aktif otomatis saat `SENTRY_DSN` terisi, no-op saat kosong.
 * - Menyensor token, Bearer JWT, Cookie, apikey, dan URL kredensial sebelum keluar.
 */
import { randomUUID } from "node:crypto";

const SENSITIVE_KEY_RE =
  /pass(word)?|secret|token|authorization|cookie|apikey|api_key|service_role|credential|private_key|signature|dsn/i;

export function scrubMobileText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer <redacted>")
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "<jwt-redacted>")
    .replace(/(rediss?|postgres(?:ql)?|https?):\/\/[^:@\s]*:[^@\s]+@/gi, "$1://<redacted>@")
    .replace(/\b(sk_live|sb_secret|ck_|ghp_|xoxb-)[A-Za-z0-9_-]{6,}\b/g, "$1<redacted>");
}

function scrubObj(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return scrubMobileText(value).slice(0, 600);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => scrubObj(item, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 25)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? "<redacted>" : scrubObj(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

export function parseMobileSentryDsn(rawOverride?: string | null) {
  const raw = (rawOverride ?? process.env.SENTRY_DSN ?? "").trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const publicKey = u.username.trim();
    const segments = u.pathname.split("/").filter(Boolean);
    const projectId = segments.pop() ?? "";
    if (!publicKey || !projectId || !/^\d+$/.test(projectId)) return null;
    const prefix = segments.length > 0 ? `/${segments.join("/")}` : "";
    return {
      endpoint: `${u.protocol}//${u.host}${prefix}/api/${projectId}/envelope/`,
      publicKey,
      host: u.host,
      projectId,
      rawDsn: raw,
    };
  } catch {
    return null;
  }
}

export function getMobileSentryStatus(): { configured: boolean; host: string | null } {
  const dsn = parseMobileSentryDsn();
  return { configured: Boolean(dsn), host: dsn?.host ?? null };
}

function parseFrames(stack?: string) {
  if (!stack) return [];
  const frames: Array<{ filename: string; function: string; lineno?: number; colno?: number }> = [];
  for (const line of stack.split("\n").slice(1, 20)) {
    const m = line.match(/at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?$/);
    if (!m) continue;
    frames.push({
      function: (m[1] || "<anonymous>").trim().slice(0, 120),
      filename: scrubMobileText(m[2].trim()).slice(0, 200),
      lineno: Number(m[3]),
      colno: Number(m[4]),
    });
  }
  return frames.reverse();
}

export function captureMobileException(
  err: unknown,
  ctx: {
    requestId?: string;
    path?: string;
    method?: string;
    extra?: Record<string, unknown>;
  } = {},
): void {
  const errorObj = err instanceof Error ? err : new Error(typeof err === "string" ? err : "Unknown error");
  const safeMessage = scrubMobileText(errorObj.message || "Unknown error").slice(0, 500);

  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      service: "ebrystore-mobile-api",
      level: "error",
      event: "unhandled_error",
      requestId: ctx.requestId ?? "unknown",
      path: ctx.path,
      method: ctx.method,
      errorName: errorObj.name || "Error",
      message: safeMessage,
    }),
  );

  const dsn = parseMobileSentryDsn();
  if (!dsn) return;

  const eventId = randomUUID().replace(/-/g, "");
  const envelopeHeader = JSON.stringify({
    event_id: eventId,
    sent_at: new Date().toISOString(),
    dsn: dsn.rawDsn,
  });
  const itemHeader = JSON.stringify({ type: "event", content_type: "application/json" });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: "node",
    level: "error",
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || "production",
    release: process.env.SENTRY_RELEASE || "ebrystore-mobile-api",
    server_name: "ebrystore-mobile-api",
    tags: {
      service: "ebrystore-mobile-api",
      ...(ctx.requestId ? { request_id: ctx.requestId } : {}),
    },
    request: ctx.path ? { url: scrubMobileText(ctx.path), method: ctx.method || "GET" } : undefined,
    extra: scrubObj(ctx.extra ?? {}),
    exception: {
      values: [
        {
          type: errorObj.name || "Error",
          value: safeMessage,
          stacktrace: { frames: parseFrames(errorObj.stack) },
        },
      ],
    },
  });

  const body = `${envelopeHeader}\n${itemHeader}\n${payload}`;
  void fetch(dsn.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=ebrystore-mobile-api/1.0, sentry_key=${dsn.publicKey}`,
    },
    body,
    signal: AbortSignal.timeout(2_500),
  }).catch(() => {});
}
