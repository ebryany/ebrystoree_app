import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { _setRedisCacheClientForTest, buildBullMqConnectionOptions } from "@/lib/redis.server";
import { clearServerCache, getOrLoad } from "@/lib/server-cache.server";
import {
  enqueueEmailDispatchJob,
  enqueueWaDispatchJob,
  getJobQueueHealthSnapshot,
} from "@/lib/job-queue.server";
import {
  captureServerException,
  parseSentryDsn,
  scrubMeta,
  scrubSensitiveString,
} from "@/lib/observability.server";

function createFakeRedis() {
  const kv = new Map<string, string>();
  const published: Array<{ channel: string; message: string }> = [];
  const calls = { get: 0, set: 0, incr: 0, publish: 0 };

  const client = {
    status: "ready",
    get: vi.fn(async (k: string) => {
      calls.get += 1;
      return kv.get(k) ?? null;
    }),
    set: vi.fn(async (k: string, v: string) => {
      calls.set += 1;
      kv.set(k, v);
      return "OK";
    }),
    incr: vi.fn(async (k: string) => {
      calls.incr += 1;
      const next = (Number.parseInt(kv.get(k) ?? "0", 10) || 0) + 1;
      kv.set(k, String(next));
      return next;
    }),
    publish: vi.fn(async (channel: string, message: string) => {
      calls.publish += 1;
      published.push({ channel, message });
      return 1;
    }),
  };

  return { client, kv, published, calls };
}

describe("Tahap 1-3 Backend Infra: Valkey L2 Cache, BullMQ Queue & Observability", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    _setRedisCacheClientForTest(null);
    clearServerCache();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    _setRedisCacheClientForTest(null);
    clearServerCache();
  });

  it("serves public catalog namespaces from shared Valkey L2 across L1 clears and invalidates via O(1) epoch bump", async () => {
    const fake = createFakeRedis();
    vi.stubEnv("REDIS_CACHE_URL", "redis://127.0.0.1:6379");
    _setRedisCacheClientForTest(fake.client as any);

    const loader = vi.fn(async () => ({ items: ["pulsa-10k"], ts: 1 }));
    const first = await getOrLoad("terasppob", "public-catalog", 30_000, loader);
    expect(first.items).toEqual(["pulsa-10k"]);
    expect(loader).toHaveBeenCalledTimes(1);

    // Tunggu async fire-and-forget L2 write selesai
    await new Promise((r) => setTimeout(r, 15));
    expect(fake.calls.set).toBe(1);

    // Simulasikan Worker 2 (L1 kosong) membaca kunci L2 yang sama tanpa memanggil loader
    _setRedisCacheClientForTest(null);
    clearServerCache();
    _setRedisCacheClientForTest(fake.client as any);

    const second = await getOrLoad("terasppob", "public-catalog", 30_000, loader);
    expect(second.items).toEqual(["pulsa-10k"]);
    expect(loader).toHaveBeenCalledTimes(1);

    // clearServerCache menaikkan epoch di Valkey & mem-publish invalidasi
    clearServerCache("terasppob");
    await new Promise((r) => setTimeout(r, 15));
    expect(fake.calls.incr).toBeGreaterThanOrEqual(1);
    expect(fake.published.some((p) => p.message === "terasppob")).toBe(true);

    // Pembacaan berikutnya tidak memakai data epoch lama
    const third = await getOrLoad("terasppob", "public-catalog", 30_000, loader);
    expect(third.items).toEqual(["pulsa-10k"]);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("never writes sensitive/secret config namespaces (sennpayy-cfg, digitalpedia-cfg) into shared Valkey L2", async () => {
    const fake = createFakeRedis();
    vi.stubEnv("REDIS_CACHE_URL", "redis://127.0.0.1:6379");
    _setRedisCacheClientForTest(fake.client as any);

    await getOrLoad("sennpayy-cfg", "effective", 30_000, async () => ({ apiKey: "secret-123" }));
    await getOrLoad("digitalpedia-cfg", "effective", 30_000, async () => ({ apiKey: "secret-456" }));
    await new Promise((r) => setTimeout(r, 15));

    expect(fake.calls.set).toBe(0);
    expect(fake.calls.get).toBe(0);
  });

  it("falls back gracefully to loader when Valkey cache errors", async () => {
    vi.stubEnv("REDIS_CACHE_URL", "redis://127.0.0.1:6379");
    _setRedisCacheClientForTest({
      status: "ready",
      get: vi.fn(async () => {
        throw new Error("ETIMEDOUT");
      }),
      set: vi.fn(async () => {
        throw new Error("ETIMEDOUT");
      }),
    } as any);

    const res = await getOrLoad("catalog:home", "v1", 10_000, async () => ({ ok: true }));
    expect(res).toEqual({ ok: true });
  });

  it("parses BullMQ Redis queue URL safely and degrades cleanly when REDIS_QUEUE_URL is unset", async () => {
    const opts = buildBullMqConnectionOptions("redis://:s3cr3t@127.0.0.1:6380/2");
    expect(opts).toMatchObject({
      host: "127.0.0.1",
      port: 6380,
      db: 2,
      password: "s3cr3t",
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });

    vi.stubEnv("REDIS_QUEUE_URL", "");
    vi.stubEnv("REDIS_URL", "");
    expect(await enqueueWaDispatchJob({ orderId: "ord-1" })).toBe(false);
    expect(await enqueueEmailDispatchJob({ orderId: "ord-1" })).toBe(false);
    const health = await getJobQueueHealthSnapshot();
    expect(health.configured).toBe(false);
  });

  it("parses Sentry DSN, scrubs sensitive tokens/credentials, and sends Sentry v7 envelope when configured", async () => {
    expect(parseSentryDsn("https://abc123key@o999.ingest.sentry.io/4501234")).toMatchObject({
      endpoint: "https://o999.ingest.sentry.io/api/4501234/envelope/",
      publicKey: "abc123key",
      projectId: "4501234",
    });
    expect(parseSentryDsn("not-a-valid-url")).toBeNull();

    const scrubbed = scrubSensitiveString(
      "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig redis://:mypass@127.0.0.1:6379 sk_live_secret12345",
    );
    expect(scrubbed).not.toContain("mypass");
    expect(scrubbed).not.toContain("eyJhbGci");
    expect(scrubbed).not.toContain("secret12345");

    const meta = scrubMeta({
      authorization: "Bearer xyz",
      api_key: "topsecret",
      safeField: "ok",
    }) as Record<string, unknown>;
    expect(meta.authorization).toBe("<redacted>");
    expect(meta.api_key).toBe("<redacted>");
    expect(meta.safeField).toBe("ok");

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ id: "evt" }), { status: 200 }));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    vi.stubEnv("SENTRY_DSN", "https://pub123@sentry.example.com/42");
    captureServerException(new Error("Boom with Bearer secret_token_123456"), {
      requestId: "req-1",
      path: "/api/test",
      method: "POST",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://sentry.example.com/api/42/envelope/");
    expect(String(init?.body)).not.toContain("secret_token_123456");
    expect(String(init?.body)).toContain("Bearer <redacted>");
    expect(errSpy).toHaveBeenCalledTimes(1);
  });
});
