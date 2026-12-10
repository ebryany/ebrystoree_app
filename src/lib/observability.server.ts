/**
 * Observability & Error Tracking terpusat (server-only) untuk Web SSR & BullMQ Worker EBRYSTORE.
 *
 * Fitur:
 * - Structured JSON logging siap diserap journald / Loki / Datadog.
 * - Klien resmi Sentry Envelope HTTP v7 tanpa dependensi berat / overhead OpenTelemetry RAM:
 *   aktif otomatis bila `SENTRY_DSN` terisi di `.env`, no-op 0-overhead bila kosong.
 * - Scrubber keamanan ketat menyensor token, JWT, password, Authorization, Cookie, apikey,
 *   URL kredensial, dan PII sensitif sebelum dikirim keluar atau dicetak ke log.
 */
import { randomUUID } from "node:crypto";

export type LogLevel = "info" | "warn" | "error";

export interface ParsedSentryDsn {
  endpoint: string;
  publicKey: string;
  host: string;
  projectId: string;
  rawDsn: string;
}

const SENSITIVE_KEY_RE =
  /pass(word)?|secret|token|authorization|cookie|apikey|api_key|service_role|credential|private_key|signature|dsn/i;

export function scrubSensitiveString(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer <redacted>")
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "<jwt-redacted>")
    .replace(/(rediss?|postgres(?:ql)?|https?):\/\/[^:@\s]*:[^@\s]+@/gi, "$1://<redacted>@")
    .replace(/\b(sk_live|sb_secret|ck_|ghp_|xoxb-)[A-Za-z0-9_-]{6,}\b/g, "$1<redacted>");
}

export function scrubMeta(
  value: unknown,
  depth = 0,
): unknown {
  if (depth > 4) return "[truncated]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return scrubSensitiveString(value).slice(0, 600);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => scrubMeta(item, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 30)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = "<redacted>";
      } else {
        out[k] = scrubMeta(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function parseSentryDsn(rawOverride?: string | null): ParsedSentryDsn | null {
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

export function getSentryStatus(): { configured: boolean; host: string | null } {
  const parsed = parseSentryDsn();
  return {
    configured: Boolean(parsed),
    host: parsed?.host ?? null,
  };
}

function parseStackFrames(stack?: string): Array<{ filename: string; function: string; lineno?: number; colno?: number }> {
  if (!stack) return [];
  const lines = stack.split("\n").slice(1, 25);
  const frames: Array<{ filename: string; function: string; lineno?: number; colno?: number }> = [];
  for (const line of lines) {
    const m = line.match(/at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?$/);
    if (!m) continue;
    frames.push({
      function: (m[1] || "<anonymous>").trim().slice(0, 120),
      filename: scrubSensitiveString(m[2].trim()).slice(0, 200),
      lineno: Number(m[3]),
      colno: Number(m[4]),
    });
  }
  return frames.reverse();
}

export function logStructured(
  level: LogLevel,
  event: string,
  meta: Record<string, unknown> = {},
  service = process.env.EBRY_SERVICE_NAME || "ebrystore-web",
): void {
  const entry = {
    ts: new Date().toISOString(),
    service,
    level,
    event,
    ...(scrubMeta(meta) as Record<string, unknown>),
  };
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export interface CaptureExceptionContext {
  service?: string;
  requestId?: string;
  path?: string;
  method?: string;
  jobName?: string;
  jobId?: string;
  tags?: Record<string, string>;
  extra?: Record<string, unknown>;
}

/**
 * Catat error terstruktur ke stdout/stderr dan kirim event ke Sentry bila `SENTRY_DSN` terkonfigurasi.
 * Bersifat non-blocking dan tidak pernah melempar exception baru.
 */
export function captureServerException(
  err: unknown,
  ctx: CaptureExceptionContext = {},
): void {
  const errorObj = err instanceof Error ? err : new Error(typeof err === "string" ? err : "Unknown error");
  const safeMessage = scrubSensitiveString(errorObj.message || "Unknown error").slice(0, 500);
  const service = ctx.service || process.env.EBRY_SERVICE_NAME || "ebrystore-web";

  logStructured(
    "error",
    "unhandled_exception",
    {
      errorName: errorObj.name || "Error",
      message: safeMessage,
      requestId: ctx.requestId,
      path: ctx.path,
      method: ctx.method,
      jobName: ctx.jobName,
      jobId: ctx.jobId,
      ...(ctx.tags ? { tags: ctx.tags } : {}),
    },
    service,
  );

  const dsn = parseSentryDsn();
  if (!dsn) return;

  const eventId = randomUUID().replace(/-/g, "");
  const sentAt = new Date().toISOString();
  const envelopeHeader = JSON.stringify({
    event_id: eventId,
    sent_at: sentAt,
    dsn: dsn.rawDsn,
  });
  const itemHeader = JSON.stringify({ type: "event", content_type: "application/json" });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: "node",
    level: "error",
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || "production",
    release: process.env.SENTRY_RELEASE || process.env.npm_package_version || "ebrystore",
    server_name: service,
    tags: {
      service,
      ...(ctx.requestId ? { request_id: ctx.requestId } : {}),
      ...(ctx.jobName ? { job_name: ctx.jobName } : {}),
      ...(ctx.tags ?? {}),
    },
    request: ctx.path
      ? {
          url: scrubSensitiveString(ctx.path),
          method: ctx.method || "GET",
        }
      : undefined,
    extra: scrubMeta({
      jobId: ctx.jobId,
      ...(ctx.extra ?? {}),
    }),
    exception: {
      values: [
        {
          type: errorObj.name || "Error",
          value: safeMessage,
          stacktrace: {
            frames: parseStackFrames(errorObj.stack),
          },
        },
      ],
    },
  });

  const authHeader = `Sentry sentry_version=7, sentry_client=ebrystore-observability/1.0, sentry_key=${dsn.publicKey}`;
  const body = `${envelopeHeader}\n${itemHeader}\n${payload}`;

  void fetch(dsn.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": authHeader,
    },
    body,
    signal: AbortSignal.timeout(2_500),
  }).catch(() => {
    // Jangan pernah menyebabkan error berantai saat Sentry tidak terjangkau
  });
}
