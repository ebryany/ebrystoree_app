import "./lib/error-capture";

import { clientIpFrom } from "./lib/client-ip.server";
import { consumeLastCapturedError } from "./lib/error-capture";
import {
  SECURITY_DETERRENT_404_DESCRIPTION,
  SECURITY_DETERRENT_404_TITLE,
  SECURITY_DETERRENT_SSR_PATH,
  renderErrorPage,
} from "./lib/error-page";
import {
  checkBlockedIp,
  getCachedSocSettings,
  isHoneypotPath,
  recordBlockedIpHit,
  recordHoneypotHit,
  recordHttpRequestTelemetry,
} from "./lib/live-security-telemetry.server";
import { recordServerLatency } from "./lib/perf-telemetry.server";
import {
  computePortalHostRedirect,
  isIsolatedPortalHost,
  isNataGamestoreAllowedPath,
  isNataGamestoreHost,
  resolveCanonicalRequestHost,
} from "./lib/portal-domains";
import { generateRequestId } from "./lib/security-event.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(
  response: Response,
  request: Request,
  requestId: string,
): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  const prefersJson =
    request.url.includes("/api/") ||
    request.url.includes("/mcp") ||
    request.url.includes("/_serverFn") ||
    (request.headers.get("accept")?.includes("application/json") &&
      !request.headers.get("accept")?.includes("text/html"));

  if (prefersJson) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Permintaan tidak dapat diproses saat ini.",
          requestId,
          status: 500,
        },
      }),
      { status: 500, headers: { "content-type": "application/json; charset=utf-8" } },
    );
  }

  return new Response(renderErrorPage({ status: 500, requestId }), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Security headers — diterapkan pada respons HTML (tidak menyentuh asset/API).
// CSP diset permisif-tapi-terarah karena halaman memakai inline script SSR
// (TanStack Start hydration); seluruh font kini 100% self-hosted (.woff2).
// Host Supabase diambil dari environment agar pindah project tidak memblokir fetch.
const supabaseOrigin = (() => {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "";
  try {
    return url ? new URL(url).origin : "";
  } catch {
    return "";
  }
})();
const supabaseConnectSources = supabaseOrigin
  ? `${supabaseOrigin} ${supabaseOrigin.replace(/^https:/, "wss:")}`
  : "";

// Preview Lovable memuat situs di iframe *.lovable.app; di produksi siapa pun bisa
// membuat situs *.lovable.app, jadi framing hanya diizinkan dari origin sendiri.
const isProduction = process.env.NODE_ENV === "production";
const frameAncestors = isProduction ? "'self'" : "'self' https://*.lovable.app";
const lovableConnectSource = isProduction ? "" : "https://*.lovable.app";

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https:",
  `media-src 'self' blob:${supabaseOrigin ? ` ${supabaseOrigin}` : ""}`,
  `connect-src 'self' https://challenges.cloudflare.com ${supabaseConnectSources} ${lovableConnectSource}`.replace(/\s+/g, " ").trim(),
  "frame-src 'self' https://challenges.cloudflare.com https://*.sumopod.com https://*.pymnt.app https://checkout.pymnt.app https://sennpayy.com https://www.openstreetmap.org https://maps.google.com https://www.google.com",
  `frame-ancestors ${frameAncestors}`,
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");

const SERVER_FN_SANDBOX_CSP = "default-src 'none'; sandbox; frame-ancestors 'none'";

function isServerFnPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === "/_serverfn" || lower.startsWith("/_serverfn/");
}

function isUnsafeServerFnNavigation(request: Request): boolean {
  if (request.headers.get("x-tsr-serverfn")?.toLowerCase() === "true") return false;
  const secFetchMode = (request.headers.get("sec-fetch-mode") ?? "").toLowerCase();
  const secFetchDest = (request.headers.get("sec-fetch-dest") ?? "").toLowerCase();
  if (
    secFetchMode === "navigate" ||
    secFetchDest === "document" ||
    secFetchDest === "iframe"
  ) {
    return true;
  }
  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  return (
    request.method === "GET" &&
    accept.includes("text/html") &&
    !accept.includes("application/json")
  );
}

/** Anti-CSRF defense-in-depth untuk mutasi `/_serverFn/*` (validasi Origin & Sec-Fetch-Site). */
function isCrossSiteMutationToServerFn(request: Request, requestHost: string): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;

  const secFetchSite = (request.headers.get("sec-fetch-site") ?? "").trim().toLowerCase();
  if (secFetchSite === "cross-site") return true;

  const originHeader = (request.headers.get("origin") ?? "").trim();
  if (!originHeader) return false;
  if (originHeader.toLowerCase() === "null") return true;

  try {
    const originHost = new URL(originHeader).hostname.toLowerCase();
    const targetHost = requestHost.split(":")[0]?.toLowerCase() ?? "";
    if (!targetHost) return false;
    if (originHost === targetHost) return false;
    // Izinkan paritas loopback lokal saat dev
    const isLocalOrigin = originHost === "localhost" || originHost === "127.0.0.1";
    const isLocalTarget = targetHost === "localhost" || targetHost === "127.0.0.1";
    if (!isProduction && isLocalOrigin && isLocalTarget) return false;
    return true;
  } catch {
    return true;
  }
}

function isPrivatePortalPath(url: string, requestHost = ""): boolean {
  if (isIsolatedPortalHost(requestHost)) return true;
  try {
    const parsed = new URL(url);
    if (isIsolatedPortalHost(parsed.hostname)) return true;
    const pathname = parsed.pathname.toLowerCase();
    return (
      pathname === "/admin" ||
      pathname.startsWith("/admin/") ||
      pathname === "/nata/admin" ||
      pathname.startsWith("/nata/admin/") ||
      pathname === "/as/feb/auth/admin" ||
      pathname.startsWith("/as/feb/auth/admin/") ||
      pathname === "/as/portal-handoff" ||
      pathname === "/as/scale" ||
      pathname.startsWith("/as/scale/") ||
      pathname === "/as/ai" ||
      pathname.startsWith("/as/ai/") ||
      pathname === "/as/see/securityserv" ||
      pathname.startsWith("/as/see/securityserv/") ||
      pathname === "/see" ||
      pathname.startsWith("/see/")
    );
  } catch {
    return false;
  }
}

function applySecurityHeaders(
  response: Response,
  requestId: string,
  requestUrl = "",
  requestHost = "",
  opts?: { isDeterrentHtml?: boolean },
): Response {
  const contentType = response.headers.get("content-type") ?? "";
  const isHtml = contentType.includes("text/html");
  const isPrivatePortal = isPrivatePortalPath(requestUrl, requestHost);
  let reqPath = "";
  try {
    reqPath = requestUrl ? new URL(requestUrl).pathname : "";
  } catch {
    reqPath = "";
  }
  const isServerFnUpstream = isServerFnPath(reqPath) && !opts?.isDeterrentHtml;
  const headers = new Headers(response.headers);
  // Request Reference ID unik untuk korelasi audit & security monitoring.
  if (!headers.has("X-Request-Id")) {
    headers.set("X-Request-Id", requestId);
  }
  // Berlaku untuk semua respons (HTML, JSON server function, API, gambar).
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  // HSTS diabaikan browser pada koneksi non-TLS, jadi aman dikirim juga di dev lokal.
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if (isPrivatePortal) {
    headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    headers.set("Cache-Control", "private, no-store, no-cache, must-revalidate");
  }
  if (reqPath === "/sw.js") {
    headers.set("Cache-Control", "no-cache, must-revalidate");
    headers.set("Service-Worker-Allowed", "/");
  } else if (reqPath === "/manifest.webmanifest") {
    headers.set("Content-Type", "application/manifest+json; charset=utf-8");
    headers.set("Cache-Control", "public, max-age=3600");
  }
  // Mencegah Cloudflare default-extension caching (Web Cache Deception pada rute
  // dinamis berakhiran .css/.js/.png) dan kebocoran cache lintas pengguna pada SSR,
  // server functions, webhook, serta API yang tidak menetapkan Cache-Control eksplisit.
  // Rute publik cacheable (catalog-image, service-media, og-image, sitemap.xml) sudah
  // menetapkan Cache-Control sendiri sehingga tetap dipertahankan.
  if (!headers.has("cache-control")) {
    headers.set("Cache-Control", isHtml ? "private, no-store" : "no-store");
  }
  // Defense-in-depth anti-XSS CVE-2026-102989: respons /_serverFn/* tidak boleh pernah
  // mengeksekusi skrip di browser meski suatu saat terjadi kebocoran Content-Type HTML.
  if (isServerFnUpstream) {
    headers.set("Content-Security-Policy", SERVER_FN_SANDBOX_CSP);
    headers.set("X-Frame-Options", "DENY");
  } else if (isHtml) {
    headers.set("Content-Security-Policy", CSP);
    headers.set("X-Frame-Options", "SAMEORIGIN");
    headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    headers.set("Cross-Origin-Resource-Policy", "same-origin");
    headers.set(
      "Permissions-Policy",
      "camera=(), microphone=(self), geolocation=(self), payment=(self), usb=()",
    );
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isDirectBrowserHtmlGet(request: Request): boolean {
  if (request.method !== "GET") return false;
  const accept = request.headers.get("accept") ?? "";
  if (accept.includes("application/json") && !accept.includes("text/html")) return false;
  const secFetchMode = request.headers.get("sec-fetch-mode") ?? "";
  const secFetchDest = request.headers.get("sec-fetch-dest") ?? "";
  return (
    secFetchMode === "navigate" ||
    secFetchDest === "document" ||
    accept.includes("text/html")
  );
}

function buildStaticDeterrent404(requestId: string): Response {
  return new Response(
    renderErrorPage({
      status: 404,
      title: SECURITY_DETERRENT_404_TITLE,
      description: SECURITY_DETERRENT_404_DESCRIPTION,
      requestId,
    }),
    {
      status: 404,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-robots-tag": "noindex, nofollow, noarchive",
      },
    },
  );
}

/**
 * Render halaman 404 anti-hack melalui SSR TanStack Router (`/_security-not-found`)
 * agar browser mendapat `<SiteHeader />`, `<SiteFooter />`, dan `<MobileBottomNav />`
 * yang identik dengan halaman Home, dengan fallback HTML statis bila SSR gagal.
 */
async function renderSecurityDeterrentHtmlResponse(
  request: Request,
  env: unknown,
  ctx: unknown,
  requestId: string,
  requestHost: string,
): Promise<Response> {
  try {
    const parsed = new URL(request.url);
    const ssrUrl = new URL(SECURITY_DETERRENT_SSR_PATH, parsed.origin);
    const ssrHeaders = new Headers();
    for (const name of [
      "accept",
      "accept-language",
      "host",
      "x-forwarded-host",
      "x-forwarded-proto",
      "user-agent",
    ]) {
      const value = request.headers.get(name);
      if (value) ssrHeaders.set(name, value);
    }
    if (!ssrHeaders.has("host") && requestHost) {
      ssrHeaders.set("host", requestHost);
    }
    const handler = await getServerEntry();
    const ssrRes = await handler.fetch(
      new Request(ssrUrl.toString(), { method: "GET", headers: ssrHeaders }),
      env,
      ctx,
    );
    const contentType = ssrRes.headers.get("content-type") ?? "";
    if (ssrRes.status >= 500 || !contentType.includes("text/html")) {
      return buildStaticDeterrent404(requestId);
    }
    const headers = new Headers(ssrRes.headers);
    headers.set("cache-control", "no-store");
    headers.set("x-robots-tag", "noindex, nofollow, noarchive");
    return new Response(ssrRes.body, {
      status: 404,
      statusText: "Not Found",
      headers,
    });
  } catch {
    return buildStaticDeterrent404(requestId);
  }
}

function isMcpEndpointPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === "/mcp" || lower === "/.mcp" || lower.startsWith("/.mcp/");
}

function isPostOnlyInternalApiPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return (
    lower === "/api/public/jobs" ||
    lower.startsWith("/api/public/jobs/") ||
    lower.startsWith("/api/public/payments/webhook")
  );
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const rawReqId = request.headers.get("x-request-id")?.trim() ?? "";
    const requestId = /^[a-zA-Z0-9._-]{4,64}$/.test(rawReqId) ? rawReqId : generateRequestId();
    const clientIp = clientIpFrom((name) => request.headers.get(name));
    const userAgent = request.headers.get("user-agent");
    let pathname = "/";
    let search = "";
    let urlHost = "";
    try {
      const parsed = new URL(request.url);
      pathname = parsed.pathname;
      search = parsed.search;
      urlHost = parsed.host;
    } catch {
      pathname = "/";
    }
    const requestHost = resolveCanonicalRequestHost(
      request.headers.get("host"),
      request.headers.get("x-forwarded-host"),
      urlHost,
    );

    // 1. Gerbang blokir IP instan SOC (O(1) in-memory cache)
    if (checkBlockedIp(clientIp).blocked) {
      recordBlockedIpHit(clientIp, pathname);
      return applySecurityHeaders(
        new Response("Forbidden", {
          status: 403,
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "no-store",
          },
        }),
        requestId,
        request.url,
        requestHost,
      );
    }

    // 2. Perangkap Honeypot scanner (`/.env`, `/wp-login.php`, `/phpmyadmin`, `/.git/config`, dll.)
    if (getCachedSocSettings().honeypot_enabled && isHoneypotPath(pathname)) {
      recordHoneypotHit({
        ip: clientIp,
        path: pathname,
        method: request.method,
        userAgent,
        requestId,
      });
      const accept = request.headers.get("accept") ?? "";
      const prefersJson = accept.includes("application/json") && !accept.includes("text/html");
      let response: Response;
      if (prefersJson) {
        response = new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: "NOT_FOUND",
              message: SECURITY_DETERRENT_404_DESCRIPTION,
              requestId,
              status: 404,
            },
          }),
          {
            status: 404,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "no-store",
            },
          },
        );
      } else if (isDirectBrowserHtmlGet(request)) {
        response = await renderSecurityDeterrentHtmlResponse(
          request,
          env,
          ctx,
          requestId,
          requestHost,
        );
      } else {
        response = buildStaticDeterrent404(requestId);
      }
      return applySecurityHeaders(response, requestId, request.url, requestHost);
    }

    // 2b. Endpoint MCP fail-closed saat dinonaktifkan (`ENABLE_MCP_ENDPOINT !== "true"`)
    if (isMcpEndpointPath(pathname) && process.env.ENABLE_MCP_ENDPOINT !== "true") {
      recordHttpRequestTelemetry({
        ip: clientIp,
        path: pathname,
        method: request.method,
        status: 404,
        userAgent,
        requestId,
      });
      const response = isDirectBrowserHtmlGet(request)
        ? await renderSecurityDeterrentHtmlResponse(request, env, ctx, requestId, requestHost)
        : new Response("Not Found", {
            status: 404,
            headers: {
              "content-type": "text/plain; charset=utf-8",
              "cache-control": "no-store",
            },
          });
      return applySecurityHeaders(response, requestId, request.url, requestHost);
    }

    // 2c. Akses browser langsung (GET HTML atau POST form navigation tanpa x-tsr-serverFn)
    // ke `/_serverFn/...`, cron jobs, dan webhook pembayaran (CVE-2026-102989 defense-in-depth)
    if (
      (isServerFnPath(pathname) || isPostOnlyInternalApiPath(pathname)) &&
      isDirectBrowserHtmlGet(request)
    ) {
      recordHttpRequestTelemetry({
        ip: clientIp,
        path: pathname,
        method: request.method,
        status: 404,
        userAgent,
        requestId,
      });
      const response = await renderSecurityDeterrentHtmlResponse(
        request,
        env,
        ctx,
        requestId,
        requestHost,
      );
      return applySecurityHeaders(response, requestId, request.url, requestHost, {
        isDeterrentHtml: true,
      });
    }

    if (isServerFnPath(pathname) && isCrossSiteMutationToServerFn(request, requestHost)) {
      recordHttpRequestTelemetry({
        ip: clientIp,
        path: pathname,
        method: request.method,
        status: 403,
        userAgent,
        requestId,
      });
      return applySecurityHeaders(
        new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: "CSRF_ORIGIN_MISMATCH",
              message: "Permintaan mutasi lintas origin ditolak.",
              requestId,
              status: 403,
            },
          }),
          {
            status: 403,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "no-store",
            },
          },
        ),
        requestId,
        request.url,
        requestHost,
      );
    }

    if (isServerFnPath(pathname) && isUnsafeServerFnNavigation(request)) {
      recordHttpRequestTelemetry({
        ip: clientIp,
        path: pathname,
        method: request.method,
        status: 403,
        userAgent,
        requestId,
      });
      return applySecurityHeaders(
        new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: "FORBIDDEN",
              message: "Permintaan navigasi dokumen ke endpoint RPC ditolak.",
              requestId,
              status: 403,
            },
          }),
          {
            status: 403,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "no-store",
            },
          },
        ),
        requestId,
        request.url,
        requestHost,
      );
    }

    // 3. Isolasi & redirect lintas subdomain portal internal + host white-label NataGamestore
    if (isNataGamestoreHost(requestHost) && !isNataGamestoreAllowedPath(pathname)) {
      return applySecurityHeaders(
        new Response(
          renderErrorPage({
            status: 404,
            title: "Halaman Tidak Ditemukan",
            description: "Halaman yang Anda buka tidak tersedia di NataGamestore.",
            requestId,
          }),
          {
            status: 404,
            headers: {
              "content-type": "text/html; charset=utf-8",
              "cache-control": "no-store",
            },
          },
        ),
        requestId,
        request.url,
        requestHost,
      );
    }

    if (request.method === "GET" || request.method === "HEAD") {
      const portalRedirect = computePortalHostRedirect(requestHost, pathname, search);
      if (portalRedirect) {
        return applySecurityHeaders(
          new Response(null, {
            status: 302,
            headers: {
              location: portalRedirect,
              "cache-control": "no-store",
              "x-robots-tag": "noindex, nofollow, noarchive",
            },
          }),
          requestId,
          request.url,
          requestHost,
        );
      }
    }

    try {
      const reqStartMs = performance.now();
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response, request, requestId);
      const durationMs = Math.round((performance.now() - reqStartMs) * 10) / 10;
      recordServerLatency({
        path: pathname,
        method: request.method,
        status: normalized.status,
        durationMs,
        requestId,
      });
      recordHttpRequestTelemetry({
        ip: clientIp,
        path: pathname,
        method: request.method,
        status: normalized.status,
        userAgent,
        requestId,
      });
      const secured = applySecurityHeaders(normalized, requestId, request.url, requestHost);
      secured.headers.append("Server-Timing", `app;dur=${durationMs}`);
      return secured;
    } catch (error) {
      console.error(`[server] requestId=${requestId}`, error);
      void import("./lib/observability.server")
        .then(({ captureServerException }) =>
          captureServerException(error, {
            requestId,
            path: pathname,
            method: request.method,
          }),
        )
        .catch(() => {});
      recordHttpRequestTelemetry({
        ip: clientIp,
        path: pathname,
        method: request.method,
        status: 500,
        userAgent,
        requestId,
      });
      const isApi =
        request.url.includes("/api/") ||
        request.url.includes("/mcp") ||
        request.url.includes("/_serverFn");
      if (isApi) {
        return applySecurityHeaders(
          new Response(
            JSON.stringify({
              ok: false,
              error: {
                code: "INTERNAL_ERROR",
                message: "Permintaan tidak dapat diproses saat ini.",
                requestId,
                status: 500,
              },
            }),
            { status: 500, headers: { "content-type": "application/json; charset=utf-8" } },
          ),
          requestId,
          request.url,
          requestHost,
        );
      }
      return applySecurityHeaders(
        new Response(renderErrorPage({ status: 500, requestId }), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        requestId,
        request.url,
        requestHost,
      );
    }
  },
};
