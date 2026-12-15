import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { toSafeUiErrorMessage, type ApiFailure, type ApiSuccess } from "@ebrystore/shared";

export function ok<T, M = Record<string, unknown>>(
  c: Context,
  data: T,
  meta?: M,
  status: ContentfulStatusCode = 200,
) {
  const payload: ApiSuccess<T, M> = meta ? { ok: true, data, meta } : { ok: true, data };
  return c.json(payload, status);
}

export function fail(
  c: Context,
  code: string,
  err: unknown,
  status: ContentfulStatusCode = 400,
  fallback?: string,
) {
  const raw =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err && typeof (err as any).message === "string"
        ? String((err as any).message)
        : "";
  if (raw && /(permission denied|PGRST|SQLSTATE|violates|does not exist)/i.test(raw)) {
    console.error(`[ebrystore-mobile-api] ${code} (${status}):`, raw);
  }
  const payload: ApiFailure = {
    ok: false,
    error: {
      code,
      message: toSafeUiErrorMessage(err, fallback),
    },
  };
  return c.json(payload, status);
}

export async function parseJsonBody<T>(
  c: Context,
  schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false; error: { issues: ReadonlyArray<{ message: string; path: readonly PropertyKey[] }> } } },
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return {
      ok: false,
      response: fail(c, "INVALID_JSON", "Format body JSON tidak valid.", 400),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const msg = first?.message || "Input tidak valid.";
    return {
      ok: false,
      response: fail(c, "VALIDATION_ERROR", msg, 400),
    };
  }
  return { ok: true, data: parsed.data };
}
