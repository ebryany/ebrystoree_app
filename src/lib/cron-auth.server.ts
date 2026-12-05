import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Verifikasi token cron internal secara constant-time tanpa membocorkan panjang token
 * (membandingkan digest SHA-256 dengan `crypto.timingSafeEqual`).
 */
export function verifyCronTokenValue(
  provided: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  const cleanExpected = expected?.trim() ?? "";
  const cleanProvided = provided?.trim() ?? "";
  if (!cleanExpected || !cleanProvided) return false;
  const expectedDigest = createHash("sha256").update(cleanExpected, "utf8").digest();
  const providedDigest = createHash("sha256").update(cleanProvided, "utf8").digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

/** Otorisasi request cron melalui header `Authorization: Bearer <token>` atau `x-jobs-token`. */
export function authorizeInternalCronRequest(
  request: Request,
  expected = process.env["JOBS_CRON_TOKEN"],
): boolean {
  if (!expected) return false;
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const alt = request.headers.get("x-jobs-token")?.trim() ?? "";
  return verifyCronTokenValue(bearer || alt, expected);
}
