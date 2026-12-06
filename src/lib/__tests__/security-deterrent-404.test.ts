import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import {
  SECURITY_DETERRENT_404_DESCRIPTION,
  renderErrorPage,
} from "@/lib/error-page";

describe("Friendly anti-hack 404 page for honeypots, direct _serverFn probes, and restricted portals", () => {
  it("menjaga 404 default tetap netral untuk pengguna biasa yang salah ketik URL", () => {
    const html = renderErrorPage({ status: 404 });
    expect(html).toContain("Halaman yang Anda cari tidak tersedia");
    expect(html).not.toContain("jangan di-hack");
  });

  it("merender halaman 404 HTML bermerek dengan pesan ramah untuk jalur honeypot", async () => {
    vi.resetModules();
    vi.doMock("@tanstack/react-start/server-entry", () => ({
      default: {
        fetch: vi.fn(async () => new Response("ok", { status: 200 })),
      },
    }));

    try {
      const { default: handler } = await import("@/server");
      for (const path of ["/.env", "/.env.production", "/.env.staging", "/.git/config"]) {
        const res = await handler.fetch(
          new Request(`https://app.ebrystore.my.id${path}`, {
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
      }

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
    } finally {
      vi.doUnmock("@tanstack/react-start/server-entry");
    }
  });

  it("menampilkan 404 ramah saat browser membuka /_serverFn langsung, tanpa mengganggu RPC sah", async () => {
    vi.resetModules();
    const upstreamFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.doMock("@tanstack/react-start/server-entry", () => ({
      default: { fetch: upstreamFetch },
    }));

    try {
      const { default: handler } = await import("@/server");

      // Navigasi browser langsung -> 404 HTML ramah
      const browserRes = await handler.fetch(
        new Request("https://app.ebrystore.my.id/_serverFn/c2400ac3bb9d179b06b9dbd18bdb507bf", {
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
      expect(await browserRes.text()).toContain(SECURITY_DETERRENT_404_DESCRIPTION);
      expect(upstreamFetch).not.toHaveBeenCalled();

      // Panggilan RPC aplikasi yang sah -> lolos ke server entry
      const rpcRes = await handler.fetch(
        new Request("https://app.ebrystore.my.id/_serverFn/c2400ac3bb9d179b06b9dbd18bdb507bf", {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({ data: {} }),
        }),
        {},
        {},
      );
      expect(rpcRes.status).toBe(200);
      expect(upstreamFetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.doUnmock("@tanstack/react-start/server-entry");
    }
  });

  it("meneruskan SECURITY_DETERRENT_404_DESCRIPTION pada seluruh route guard portal terbatas", () => {
    for (const file of [
      "src/routes/_authenticated/route.tsx",
      "src/routes/_authenticated/admin/route.tsx",
      "src/routes/as/see/securityserv/route.tsx",
      "src/routes/as/scale/route.tsx",
      "src/routes/see/as/socialadmin/route.tsx",
      "src/routes/see/_dashboard/route.tsx",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src).toContain("SECURITY_DETERRENT_404_DESCRIPTION");
    }
  });
});
