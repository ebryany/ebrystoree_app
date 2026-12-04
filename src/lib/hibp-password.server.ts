/**
 * Pemeriksaan kata sandi bocor menggunakan Have I Been Pwned (HIBP) Pwned Passwords Range API.
 *
 * Privasi & Keamanan (k-Anonymity):
 * - Gratis tanpa API key.
 * - Kata sandi di-hash SHA-1 secara lokal di server; HANYA 5 karakter prefix hash yang dikirim ke HIBP.
 * - Header `Add-Padding: true` mencegah analisis panjang respons.
 * - Kata sandi maupun hash penuh TIDAK PERNAH dicatat di log.
 * - Fail-open bila layanan HIBP sementara tidak terjangkau agar pengguna tidak terkunci.
 */

import { createHash } from "node:crypto";

export type PwnedPasswordCheckResult = {
  checked: boolean;
  pwned: boolean;
  breachCount: number;
};

export function parseHibpRangeBody(body: string, sha1SuffixUpper: string): number {
  const lines = body.split(/\r?\n/);
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const candidate = line.slice(0, colon).trim().toUpperCase();
    if (candidate === sha1SuffixUpper) {
      const count = Number.parseInt(line.slice(colon + 1).trim(), 10);
      return Number.isFinite(count) && count > 0 ? count : 0;
    }
  }
  return 0;
}

export async function checkPwnedPassword(
  password: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PwnedPasswordCheckResult> {
  if (!password || password.length < 4) {
    return { checked: false, pwned: false, breachCount: 0 };
  }

  const sha1 = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);

  try {
    const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
      method: "GET",
      headers: {
        "Add-Padding": "true",
        "User-Agent": "Ebrystore-Security-Check/1.0",
      },
      signal: AbortSignal.timeout(3_500),
    });
    if (!res.ok) {
      return { checked: false, pwned: false, breachCount: 0 };
    }
    const text = await res.text();
    const breachCount = parseHibpRangeBody(text, suffix);
    return {
      checked: true,
      pwned: breachCount > 0,
      breachCount,
    };
  } catch {
    // Fail-open pada gangguan jaringan HIBP agar registrasi / ganti password tetap berjalan.
    return { checked: false, pwned: false, breachCount: 0 };
  }
}

export function formatPwnedPasswordError(breachCount: number): string {
  const formatted = new Intl.NumberFormat("id-ID").format(breachCount);
  return `Kata sandi ini pernah muncul dalam ${formatted} kebocoran data publik (HIBP). Gunakan kombinasi kata sandi lain yang unik.`;
}
