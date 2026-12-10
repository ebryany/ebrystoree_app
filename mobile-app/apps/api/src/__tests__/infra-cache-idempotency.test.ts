import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { ApiAppEnv } from "../middleware/auth.js";
import { idempotencyGuard } from "../middleware/idempotency.js";
import { _setMobileRedisForTest } from "../lib/redis.js";
import { clearHotCache, getHotCacheAsync, setHotCache } from "../lib/hot-cache.js";
import {
  captureMobileException,
  parseMobileSentryDsn,
  scrubMobileText,
} from "../lib/observability.js";
import { ppobRoutes } from "../routes/ppob.js";

function createFakeMobileRedis() {
  const kv = new Map<string, string>();
  const client = {
    status: "ready",
    get: vi.fn(async (k: string) => kv.get(k) ?? null),
    set: vi.fn(async (k: string, v: string, ...args: unknown[]) => {
      const hasNx = args.includes("NX");
      if (hasNx && kv.has(k)) return null;
      kv.set(k, v);
      return "OK";
    }),
    del: vi.fn(async (...keys: string[]) => {
      let n = 0;
      for (const k of keys) {
        if (kv.delete(k)) n += 1;
      }
      return n;
    }),
  };
  return { client, kv };
}

describe("@ebrystore/api Stage 1-3: Valkey L2 Cache, Persistent Idempotency, Edge Cache & Observability", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    _setMobileRedisForTest(null);
    clearHotCache();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    _setMobileRedisForTest(null);
    clearHotCache();
  });

  it("replays idempotent POST response across process restarts using Valkey SET NX PX", async () => {
    const fake = createFakeMobileRedis();
    vi.stubEnv("REDIS_CACHE_URL", "redis://127.0.0.1:6379");
    _setMobileRedisForTest(fake.client as any);

    let executions = 0;
    const makeApp = () => {
      const app = new Hono<ApiAppEnv>();
      app.use("*", async (c, next) => {
        c.set("userId", "user-1");
        await next();
      });
      app.use("*", idempotencyGuard());
      app.post("/pay", (c) => {
        executions += 1;
        return c.json({ ok: true, seq: executions }, 201);
      });
      return app;
    };

    // Permintaan pertama pada proses 1
    const app1 = makeApp();
    const res1 = await app1.request("/pay", {
      method: "POST",
      headers: { "Idempotency-Key": "order-key-persist-001" },
    });
    expect(res1.status).toBe(201);
    expect(await res1.json()).toEqual({ ok: true, seq: 1 });
    expect(executions).toBe(1);

    // Simulasikan restart proses (instance middleware & Map in-memory benar-benar baru)
    const app2 = makeApp();
    const res2 = await app2.request("/pay", {
      method: "POST",
      headers: { "Idempotency-Key": "order-key-persist-001" },
    });
    expect(res2.status).toBe(201);
    expect(res2.headers.get("X-Idempotent-Replayed")).toBe("true");
    expect(await res2.json()).toEqual({ ok: true, seq: 1 });
    expect(executions).toBe(1);
  });

  it("releases Valkey idempotency lock when downstream handler fails with 500 so retry succeeds", async () => {
    const fake = createFakeMobileRedis();
    vi.stubEnv("REDIS_CACHE_URL", "redis://127.0.0.1:6379");
    _setMobileRedisForTest(fake.client as any);

    let attempt = 0;
    const app = new Hono<ApiAppEnv>();
    app.use("*", async (c, next) => {
      c.set("userId", "user-2");
      await next();
    });
    app.use("*", idempotencyGuard());
    app.post("/pay", (c) => {
      attempt += 1;
      if (attempt === 1) return c.json({ ok: false }, 500);
      return c.json({ ok: true, attempt }, 200);
    });

    const first = await app.request("/pay", {
      method: "POST",
      headers: { "Idempotency-Key": "order-retry-500-key" },
    });
    expect(first.status).toBe(500);

    const second = await app.request("/pay", {
      method: "POST",
      headers: { "Idempotency-Key": "order-retry-500-key" },
    });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ ok: true, attempt: 2 });
  });

  it("hydrates hot-cache from Valkey L2 after L1 is cleared", async () => {
    const fake = createFakeMobileRedis();
    vi.stubEnv("REDIS_CACHE_URL", "redis://127.0.0.1:6379");
    _setMobileRedisForTest(fake.client as any);

    setHotCache("catalog:home", { featured: ["item-a"] }, 15_000, 30_000);
    await new Promise((r) => setTimeout(r, 10));

    clearHotCache();
    const hit = await getHotCacheAsync<{ featured: string[] }>("catalog:home");
    expect(hit).toEqual({ value: { featured: ["item-a"] }, layer: "L2" });
  });

  it("caches guest /v1/ppob/catalog with public CDN-Cache-Control while keeping authenticated reseller catalog strictly private", async () => {
    const fake = createFakeMobileRedis();
    vi.stubEnv("REDIS_CACHE_URL", "redis://127.0.0.1:6379");
    _setMobileRedisForTest(fake.client as any);

    const rpc = vi.fn(async (fnName: string) => ({
      data: {
        service_active: true,
        storefront_path: "/terasppob",
        reseller:
          fnName === "digiflazz_catalog_for_user"
            ? { enabled: true, tier: "gold", daily_limit_idr: 1000000, today_spend_idr: 0 }
            : null,
        items: [
          {
            buyer_sku_code: "tsel10",
            display_name: "Telkomsel 10.000",
            category: "Pulsa",
            brand: "TELKOMSEL",
            type: "Umum",
            selling_price_idr: fnName === "digiflazz_catalog_for_user" ? 9500 : 10200,
            provider_ready: true,
            in_cutoff: false,
            start_cut_off: "",
            end_cut_off: "",
            multi: true,
            description: "Pulsa Reguler",
            sort_order: 1,
          },
        ],
      },
      error: null,
    }));

    const app = new Hono<ApiAppEnv>();
    app.use("*", async (c, next) => {
      c.set("supabaseFactory", {
        anon: () => ({ rpc }) as any,
        admin: () => ({ rpc }) as any,
        forUser: () => ({ rpc }) as any,
        verifyToken: async (tok: string) =>
          tok === "valid-reseller-jwt" ? { id: "reseller-1", email: "r@example.com" } : null,
      });
      await next();
    });
    app.route("/v1/ppob", ppobRoutes());

    // Tamu 1: MISS -> isi L1+L2 + header CDN publik
    const guest1 = await app.request("/v1/ppob/catalog");
    expect(guest1.status).toBe(200);
    expect(guest1.headers.get("X-Cache")).toBe("MISS");
    expect(guest1.headers.get("CDN-Cache-Control")).toContain("public, max-age=30");
    expect(guest1.headers.get("Vary")).toContain("Authorization");
    expect(rpc).toHaveBeenCalledTimes(1);

    // Tamu 2: HIT-L1 tanpa memanggil Supabase RPC lagi
    const guest2 = await app.request("/v1/ppob/catalog");
    expect(guest2.headers.get("X-Cache")).toBe("HIT-L1");
    expect(rpc).toHaveBeenCalledTimes(1);

    // Reseller login: wajib privat & tidak pernah memakai cache tamu
    const authRes = await app.request("/v1/ppob/catalog", {
      headers: { Authorization: "Bearer valid-reseller-jwt" },
    });
    expect(authRes.status).toBe(200);
    expect(authRes.headers.get("CDN-Cache-Control")).toBe("private, no-store");
    const authBody = (await authRes.json()) as any;
    expect(authBody.data.reseller?.enabled).toBe(true);
    expect(authBody.data.items[0].sellingPriceIdr).toBe(9500);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("scrubs secrets and dispatches Sentry envelope on unhandled Mobile API error", () => {
    expect(parseMobileSentryDsn("https://key1@sentry.ebrystore.my.id/7")?.endpoint).toBe(
      "https://sentry.ebrystore.my.id/api/7/envelope/",
    );
    expect(scrubMobileText("Bearer secret_abc_999 redis://:pw@127.0.0.1:6379")).not.toContain("pw");

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    vi.stubEnv("SENTRY_DSN", "https://key1@sentry.ebrystore.my.id/7");
    captureMobileException(new Error("Crash Bearer my_jwt_secret"), {
      requestId: "mob-123",
      path: "/v1/orders",
      method: "POST",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[1]?.body)).not.toContain("my_jwt_secret");
    expect(errSpy).toHaveBeenCalledTimes(1);
  });
});
