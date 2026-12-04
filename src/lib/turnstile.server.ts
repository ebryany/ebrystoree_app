/**
 * Verifikasi Cloudflare Turnstile sisi server (fail-closed, canonical siteverify).
 *
 * Keamanan:
 * - Secret dibaca HANYA dari `process.env.TURNSTILE_SECRET` (tidak pernah di client/log/DB).
 * - Hostname yang diterima di produksi WAJIB domain produksi (`TURNSTILE_HOSTNAMES`, default
 *   `app.ebrystore.my.id`), tidak pernah mengizinkan `localhost` / `127.0.0.1` di produksi.
 * - Validasi ketat: `success === true`, `action === expectedAction`, `expectedHostnames.has(hostname)`.
 * - Fail-closed pada error jaringan, HTTP non-2xx, atau JSON tidak valid.
 */

export const DEFAULT_TURNSTILE_SITE_KEY = "0x4AAAAAAGgTiqyJfd0jxmGy";

export type TurnstileAction = "login" | "signup" | "admin_login" | "growth_login";

export type TurnstileVerifyResult =
  | { ok: true; enforced: boolean; hostname?: string }
  | { ok: false; enforced: true; reasonCode: string; error: string };

export function getTurnstileSiteKey(): string {
  return (
    process.env.TURNSTILE_SITE_KEY?.trim() ||
    process.env.VITE_TURNSTILE_SITE_KEY?.trim() ||
    DEFAULT_TURNSTILE_SITE_KEY
  );
}

/**
 * Turnstile aktif & fail-closed segera setelah `TURNSTILE_SECRET` terpasang di environment server.
 * Saat `TURNSTILE_SECRET` belum dipasang, login/daftar tetap berfungsi tanpa mengunci admin,
 * sementara dashboard SOC menampilkan status "Menunggu TURNSTILE_SECRET".
 */
export function isTurnstileEnforced(): boolean {
  return Boolean(process.env.TURNSTILE_SECRET?.trim() && getTurnstileSiteKey());
}

export function resolveTurnstileExpectedHostnames(): Set<string> {
  const raw = process.env.TURNSTILE_HOSTNAMES?.trim();
  const isProd = process.env.NODE_ENV === "production";
  if (raw) {
    const parsed = raw
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter((h) => {
        if (!h) return false;
        // Cegah kebocoran localhost di produksi meski salah konfigurasi
        if (isProd && (h === "localhost" || h === "127.0.0.1")) return false;
        return true;
      });
    return new Set(parsed);
  }
  return new Set(
    isProd
      ? [
          "app.ebrystore.my.id",
          "dash-sysadmin.ebrystore.my.id",
          "studio-sys.ebrystore.my.id",
          "syssecurity-system.ebrystore.my.id",
        ]
      : [
          "localhost",
          "127.0.0.1",
          "app.ebrystore.my.id",
          "dash-sysadmin.ebrystore.my.id",
          "studio-sys.ebrystore.my.id",
          "syssecurity-system.ebrystore.my.id",
        ],
  );
}

export async function verifyTurnstileToken(params: {
  token: string | null | undefined;
  expectedAction: TurnstileAction;
  clientIp?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileVerifyResult> {
  const secret = process.env.TURNSTILE_SECRET?.trim();
  if (!secret) {
    return { ok: true, enforced: false };
  }

  const expectedHostnames = resolveTurnstileExpectedHostnames();
  if (expectedHostnames.size === 0) {
    return {
      ok: false,
      enforced: true,
      reasonCode: "TURNSTILE_HOSTNAMES_UNCONFIGURED",
      error: "Verifikasi keamanan anti-bot belum terkonfigurasi dengan benar.",
    };
  }

  const token = typeof params.token === "string" ? params.token.trim() : "";
  if (token.length === 0 || token.length > 2048) {
    return {
      ok: false,
      enforced: true,
      reasonCode: "TURNSTILE_TOKEN_MISSING",
      error: "Selesaikan verifikasi keamanan (Cloudflare Turnstile) terlebih dahulu.",
    };
  }

  const form = new URLSearchParams({
    secret,
    response: token,
  });
  if (params.clientIp && params.clientIp !== "unknown") {
    form.set("remoteip", params.clientIp);
  }

  const doFetch = params.fetchImpl ?? fetch;
  let parsed: {
    success?: boolean;
    action?: string;
    hostname?: string;
    "error-codes"?: string[];
  };

  try {
    const response = await doFetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: form,
    });
    if (!response.ok) {
      return {
        ok: false,
        enforced: true,
        reasonCode: `TURNSTILE_HTTP_${response.status}`,
        error: "Verifikasi keamanan gagal diproses. Silakan coba lagi.",
      };
    }
    parsed = (await response.json()) as typeof parsed;
  } catch {
    // Fail closed pada timeout/network error/JSON rusak
    return {
      ok: false,
      enforced: true,
      reasonCode: "TURNSTILE_NETWORK_FAILURE",
      error: "Verifikasi keamanan tidak dapat dihubungi. Silakan muat ulang dan coba lagi.",
    };
  }

  const returnedHostname = String(parsed.hostname ?? "").trim().toLowerCase();
  if (
    parsed.success !== true ||
    parsed.action !== params.expectedAction ||
    !expectedHostnames.has(returnedHostname)
  ) {
    return {
      ok: false,
      enforced: true,
      reasonCode:
        parsed.success !== true
          ? `TURNSTILE_REJECTED:${(parsed["error-codes"] ?? []).join(",") || "unknown"}`
          : parsed.action !== params.expectedAction
            ? "TURNSTILE_ACTION_MISMATCH"
            : "TURNSTILE_HOSTNAME_MISMATCH",
      error: "Verifikasi anti-bot tidak valid atau kedaluwarsa. Silakan ulangi verifikasi.",
    };
  }

  return { ok: true, enforced: true, hostname: returnedHostname };
}
