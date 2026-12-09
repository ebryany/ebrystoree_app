import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import {
  SECURITY_DETERRENT_404_DESCRIPTION,
  SECURITY_DETERRENT_SSR_PATH,
  isSecurityDeterrentPath,
  renderErrorPage,
} from "@/lib/error-page";

const MOCK_SSR_404_HTML = `<!doctype html><html lang="id"><body><header data-testid="site-header">Ebrystore</header><main>${SECURITY_DETERRENT_404_DESCRIPTION}</main><footer data-testid="site-footer">Kebijakan</footer></body></html>`;

describe("Friendly anti-hack 404 page aligned with Home navbar & footer", () => {
  it("menjaga 404 default tetap netral untuk pengguna biasa yang salah ketik URL", () => {
    const html = renderErrorPage({ status: 404 });
    expect(html).toContain("Halaman yang Anda cari tidak tersedia");
    expect(html).not.toContain("jangan di-hack");
    expect(html).toContain('<meta name="color-scheme" content="light dark" />');
    expect(html).toContain("color-scheme: light dark;");
    expect(html).toContain("Lewati ke konten utama");
    expect(html).toContain("Teras");
    expect(html).toContain("Kebijakan");
  });

  it("mengklasifikasikan jalur honeypot & endpoint internal secara akurat tanpa salah menandai URL publik", () => {
    for (const p of [
      SECURITY_DETERRENT_SSR_PATH,
      "/.env",
      "/.env.production",
      "/.env.staging",
      "/.git/config",
      "/wp-login.php",
      "/_serverFn/c2400ac3bb9d179b06b9dbd18bdb507bf",
      "/mcp",
      "/.mcp/list-tools",
      "/.mcp/invoke-tool/manage-user-role",
      "/api/public/jobs/email-dispatch",
      "/api/public/payments/webhook/sennpayy",
    ]) {
      expect(isSecurityDeterrentPath(p)).toBe(true);
    }

    for (const safe of [
      "/",
      "/produk",
      "/produk-tidak-ada",
      "/halaman-typo-biasa",
      "/api/health",
      "/api/v1/catalog/products",
    ]) {
      expect(isSecurityDeterrentPath(safe)).toBe(false);
    }
  });

  it("merender 404 SSR Home chrome untuk browser pada honeypot, dan fallback ringan untuk JSON/bot non-HTML", async () => {
    vi.resetModules();
    const upstreamFetch = vi.fn(async (req: Request) => {
      const url = new URL(req.url);
      expect(url.pathname).toBe(SECURITY_DETERRENT_SSR_PATH);
      expect(req.headers.get("cookie")).toBeNull();
      return new Response(MOCK_SSR_404_HTML, {
        status: 404,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    });
    vi.doMock("@tanstack/react-start/server-entry", () => ({
      default: { fetch: upstreamFetch },
    }));

    try {
      const { default: handler } = await import("@/server");
      for (const path of ["/.env", "/.env.production", "/.env.staging", "/.git/config"]) {
        const res = await handler.fetch(
          new Request(`https://app.ebrystore.my.id${path}`, {
            method: "GET",
            headers: {
              Accept: "text/html,application/xhtml+xml",
              Cookie: "sb-secret=must-not-forward",
            },
          }),
          {},
          {},
        );
        expect(res.status).toBe(404);
        expect(res.headers.get("content-type")).toContain("text/html");
        expect(res.headers.get("x-robots-tag")).toContain("noindex");
        const body = await res.text();
        expect(body).toContain('data-testid="site-header"');
        expect(body).toContain('data-testid="site-footer"');
        expect(body).toContain(SECURITY_DETERRENT_404_DESCRIPTION);
      }
      expect(upstreamFetch).toHaveBeenCalledTimes(4);

      // Scanner JSON tidak memicu SSR
      const jsonRes = await handler.fetch(
        new Request("https://app.ebrystore.my.id/.env", {
          method: "GET",
          headers: { Accept: "application/json" },
        }),
        {},
        {},
      );
      expect(jsonRes.status).toBe(404);
      expect(jsonRes.headers.get("content-type")).toContain("application/json");
      const payload = (await jsonRes.json()) as { error?: { message?: string } };
      expect(payload.error?.message).toBe(SECURITY_DETERRENT_404_DESCRIPTION);
      expect(upstreamFetch).toHaveBeenCalledTimes(4);

      // Bot curl `*/*` atau POST tidak memicu SSR
      const botRes = await handler.fetch(
        new Request("https://app.ebrystore.my.id/.env", {
          method: "GET",
          headers: { Accept: "*/*" },
        }),
        {},
        {},
      );
      expect(botRes.status).toBe(404);
      expect(await botRes.text()).toContain(SECURITY_DETERRENT_404_DESCRIPTION);
      expect(upstreamFetch).toHaveBeenCalledTimes(4);
    } finally {
      vi.doUnmock("@tanstack/react-start/server-entry");
    }
  });

  it("tetap fallback aman ke HTML statis 404 saat SSR gagal di honeypot", async () => {
    vi.resetModules();
    vi.doMock("@tanstack/react-start/server-entry", () => ({
      default: {
        fetch: vi.fn(async () => {
          throw new Error("ssr down");
        }),
      },
    }));

    try {
      const { default: handler } = await import("@/server");
      const res = await handler.fetch(
        new Request("https://app.ebrystore.my.id/.env", {
          method: "GET",
          headers: { Accept: "text/html,application/xhtml+xml" },
        }),
        {},
        {},
      );
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type")).toContain("text/html");
      const body = await res.text();
      expect(body).toContain("<!doctype html>");
      expect(body).toContain(SECURITY_DETERRENT_404_DESCRIPTION);
    } finally {
      vi.doUnmock("@tanstack/react-start/server-entry");
    }
  });

  it("mengarahkan navigasi browser ke /_serverFn, /mcp, cron jobs, dan webhook ke 404 SSR tanpa mengganggu POST/RPC sah", async () => {
    vi.resetModules();
    const seenPaths: string[] = [];
    const upstreamFetch = vi.fn(async (req: Request) => {
      const pathname = new URL(req.url).pathname;
      seenPaths.push(`${req.method} ${pathname}`);
      if (pathname === SECURITY_DETERRENT_SSR_PATH) {
        return new Response(MOCK_SSR_404_HTML, {
          status: 404,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.doMock("@tanstack/react-start/server-entry", () => ({
      default: { fetch: upstreamFetch },
    }));

    const prevMcp = process.env.ENABLE_MCP_ENDPOINT;
    delete process.env.ENABLE_MCP_ENDPOINT;

    try {
      const { default: handler } = await import("@/server");

      for (const path of [
        "/_serverFn/c2400ac3bb9d179b06b9dbd18bdb507bf",
        "/mcp",
        "/.mcp/list-tools",
        "/api/public/jobs/email-dispatch",
        "/api/public/payments/webhook/sennpayy",
      ]) {
        const browserRes = await handler.fetch(
          new Request(`https://app.ebrystore.my.id${path}`, {
            method: "GET",
            headers: {
              Accept: "text/html,application/xhtml+xml",
              "Sec-Fetch-Mode": "navigate",
              "Sec-Fetch-Dest": "document",
            },
          }),
          {},
          {},
        );
        expect(browserRes.status).toBe(404);
        expect(browserRes.headers.get("content-type")).toContain("text/html");
        const html = await browserRes.text();
        expect(html).toContain('data-testid="site-header"');
        expect(html).toContain(SECURITY_DETERRENT_404_DESCRIPTION);
      }

      // Non-HTML probe ke /mcp & /.mcp/list-tools tetap fail-closed 404 tanpa menyentuh upstream
      const mcpApiRes = await handler.fetch(
        new Request("https://app.ebrystore.my.id/.mcp/list-tools", {
          method: "POST",
          headers: { Accept: "application/json" },
        }),
        {},
        {},
      );
      expect(mcpApiRes.status).toBe(404);

      // Panggilan POST sah ke RPC, cron job, dan payment webhook lolos normal
      for (const legitimatePost of [
        "/_serverFn/c2400ac3bb9d179b06b9dbd18bdb507bf",
        "/api/public/jobs/email-dispatch",
        "/api/public/payments/webhook/sennpayy",
      ]) {
        const res = await handler.fetch(
          new Request(`https://app.ebrystore.my.id${legitimatePost}`, {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/json" },
            body: JSON.stringify({ data: {} }),
          }),
          {},
          {},
        );
        expect(res.status).toBe(200);
      }

      expect(seenPaths).toContain("POST /_serverFn/c2400ac3bb9d179b06b9dbd18bdb507bf");
      expect(seenPaths).toContain("POST /api/public/jobs/email-dispatch");
      expect(seenPaths).toContain("POST /api/public/payments/webhook/sennpayy");
      expect(seenPaths).not.toContain("POST /.mcp/list-tools");
    } finally {
      if (prevMcp !== undefined) process.env.ENABLE_MCP_ENDPOINT = prevMcp;
      vi.doUnmock("@tanstack/react-start/server-entry");
    }
  });

  it("menyelaraskan SecurityErrorView dengan chrome Home penuh dan seluruh guard portal terbatas", () => {
    const viewSrc = readFileSync("src/components/security-error-page.tsx", "utf8");
    expect(viewSrc).toContain("<SiteHeader forcePublicChrome />");
    expect(viewSrc).toContain("<SiteFooter />");
    expect(viewSrc).toContain("<MobileBottomNav forceShow />");

    const rootSrc = readFileSync("src/routes/__root.tsx", "utf8");
    expect(rootSrc).toContain("isSecurityDeterrentPath");
    expect(rootSrc).toContain("SECURITY_DETERRENT_404_DESCRIPTION");

    for (const file of [
      "src/routes/_authenticated/route.tsx",
      "src/routes/_authenticated/admin/route.tsx",
      "src/routes/_authenticated/operator.tsx",
      "src/routes/as/see/securityserv/route.tsx",
      "src/routes/as/scale/route.tsx",
      "src/routes/as/ai/route.tsx",
      "src/routes/see/as/socialadmin/route.tsx",
      "src/routes/see/_dashboard/route.tsx",
      "src/routes/as.portal-handoff.tsx",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src).toContain("SECURITY_DETERRENT_404_DESCRIPTION");
    }
  });
});
