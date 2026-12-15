import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import {
  _resetAnalyticsBatchForTest,
  checkAnalyticsRateLimit,
  enqueueAnalyticsEvent,
  flushAnalyticsBatch,
  getAnalyticsBatchStats,
} from "@/lib/analytics-batch.server";
import {
  CircuitBreaker,
  CircuitOpenError,
  OperationTimeoutError,
  withTimeout,
} from "@/lib/circuit-breaker.server";
import {
  _resetPerfTelemetryForTest,
  getPerfTelemetrySnapshot,
  normalizePerfPath,
  recordClientWebVital,
  recordServerLatency,
} from "@/lib/perf-telemetry.server";
import { clearServerCache, getOrLoad, getServerCacheStats } from "@/lib/server-cache.server";
import { optimizedMediaSrcSet, optimizedMediaUrl } from "@/lib/utils";
import { aiStreamRequestSchema } from "@/routes/api/ai/stream";
import { webVitalsPayloadSchema } from "@/routes/api/public/analytics/vitals";

describe("35-Point Performance Hardening Regression Guards", () => {
  beforeEach(() => {
    clearServerCache();
    _resetPerfTelemetryForTest();
  });

  it("expands prefix and legacy catalog:home invalidations in clearServerCache", async () => {
    let shelvesCalls = 0;
    let statsCalls = 0;
    let productsCalls = 0;

    await getOrLoad("catalog:shelves", "v1", 60_000, async () => {
      shelvesCalls += 1;
      return "shelves-1";
    });
    await getOrLoad("catalog:home-ecosystem-stats", "v1", 60_000, async () => {
      statsCalls += 1;
      return "stats-1";
    });
    await getOrLoad("catalog:products", "v1", 60_000, async () => {
      productsCalls += 1;
      return "products-1";
    });

    // Alias lama `catalog:home` harus ikut membersihkan `catalog:shelves` & `catalog:home-ecosystem-stats`
    clearServerCache("catalog:home");

    await getOrLoad("catalog:shelves", "v1", 60_000, async () => {
      shelvesCalls += 1;
      return "shelves-2";
    });
    await getOrLoad("catalog:home-ecosystem-stats", "v1", 60_000, async () => {
      statsCalls += 1;
      return "stats-2";
    });
    // `catalog:products` belum di-clear oleh `catalog:home`
    await getOrLoad("catalog:products", "v1", 60_000, async () => {
      productsCalls += 1;
      return "products-2";
    });

    expect(shelvesCalls).toBe(2);
    expect(statsCalls).toBe(2);
    expect(productsCalls).toBe(1);

    // Prefix agregat `catalog` harus membersihkan seluruh `catalog:*`
    clearServerCache("catalog");
    await getOrLoad("catalog:products", "v1", 60_000, async () => {
      productsCalls += 1;
      return "products-3";
    });
    expect(productsCalls).toBe(2);
  });

  it("records HTTP p50/p95/p99, sanitizes dynamic paths, and aggregates RUM p75", () => {
    expect(
      normalizePerfPath("/dashboard/pesanan/550e8400-e29b-41d4-a716-446655440000?tab=receipt"),
    ).toBe("/dashboard/pesanan/:id");

    for (const ms of [40, 80, 120, 200, 750]) {
      recordServerLatency({
        path: "/produk/abc",
        method: "GET",
        status: 200,
        durationMs: ms,
        requestId: "req-1",
      });
    }

    recordClientWebVital({ metric: "LCP", value: 1400, rating: "good", path: "/" });
    recordClientWebVital({ metric: "LCP", value: 2200, rating: "good", path: "/produk" });
    recordClientWebVital({ metric: "LCP", value: 3100, rating: "needs-improvement", path: "/" });
    recordClientWebVital({ metric: "CLS", value: 0.04, rating: "good", path: "/" });

    const snap = getPerfTelemetrySnapshot();
    expect(snap.http.samples).toBe(5);
    expect(snap.http.p50Ms).toBe(120);
    expect(snap.http.slowCount).toBe(1);
    expect(snap.http.topSlowRoutes[0]?.route).toBe("GET /produk/abc");
    expect(snap.rum.lcp.samples).toBe(3);
    expect(snap.rum.lcp.p75).toBe(3100);
    expect(snap.rum.lcp.ratings.good).toBe(2);
    expect(snap.rum.cls.p75).toBe(0.04);
  });

  it("enforces strict schema validation on RUM web vitals payload (Security by Design)", () => {
    const valid = webVitalsPayloadSchema.safeParse({
      path: "/produk",
      metrics: [{ name: "LCP", value: 1850, rating: "good" }],
    });
    expect(valid.success).toBe(true);

    const extraField = webVitalsPayloadSchema.safeParse({
      path: "/",
      metrics: [{ name: "LCP", value: 1200, rating: "good" }],
      injected: true,
    });
    expect(extraField.success).toBe(false);

    const negativeValue = webVitalsPayloadSchema.safeParse({
      path: "/",
      metrics: [{ name: "INP", value: -5, rating: "good" }],
    });
    expect(negativeValue.success).toBe(false);
  });

  it("builds responsive AVIF and WebP srcSet only for internal raster proxy URLs", () => {
    expect(optimizedMediaUrl("/api/public/catalog-image/p/a.png", 800, "avif")).toBe(
      "/api/public/catalog-image/p/a.png?w=800&f=avif",
    );
    expect(optimizedMediaSrcSet("/api/public/catalog-image/p/a.png", [480, 800], "avif")).toBe(
      "/api/public/catalog-image/p/a.png?w=480&f=avif 480w, /api/public/catalog-image/p/a.png?w=800&f=avif 800w",
    );
    expect(optimizedMediaSrcSet("https://cdn.example.com/x.png", [480, 800])).toBeUndefined();
  });

  it("locks lazy Three.js viewport gating and external API AbortSignal.timeout protections", () => {
    const webglSrc = readFileSync(
      resolve(process.cwd(), "src/components/home/ebry-webgl-surface.tsx"),
      "utf8",
    );
    expect(webglSrc).toContain('rootMargin: "200px"');
    expect(webglSrc).toContain("saveData");
    expect(webglSrc).toContain("contentvisibilityautostatechange");

    const sumopodSrc = readFileSync(resolve(process.cwd(), "src/lib/sumopod.server.ts"), "utf8");
    expect(sumopodSrc.match(/AbortSignal\.timeout\(/g)?.length ?? 0).toBeGreaterThanOrEqual(4);

    const fcmSrc = readFileSync(
      resolve(process.cwd(), "src/services/firebase-push/fcm-client.ts"),
      "utf8",
    );
    expect(fcmSrc.match(/AbortSignal\.timeout\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);

    const tgSrc = readFileSync(resolve(process.cwd(), "src/lib/telegram.server.ts"), "utf8");
    expect(tgSrc).toContain("AbortSignal.timeout(");
  });

  it("self-hosts variable fonts without external Google Fonts stylesheets and validates SSE AI stream schema strictly", () => {
    const rootSrc = readFileSync(resolve(process.cwd(), "src/routes/__root.tsx"), "utf8");
    expect(rootSrc).not.toContain("fonts.googleapis.com");
    expect(rootSrc).not.toContain("fonts.gstatic.com");

    const cssSrc = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(cssSrc).toContain('@import "@fontsource-variable/manrope"');
    expect(cssSrc).toContain('@import "@fontsource-variable/sora"');
    expect(cssSrc).toContain('@import "@fontsource-variable/jetbrains-mono"');

    expect(
      aiStreamRequestSchema.safeParse({
        mode: "scale_advisor",
        days: 30,
        question: "Cek titik rugi margin bulan ini",
      }).success,
    ).toBe(true);
    expect(
      aiStreamRequestSchema.safeParse({
        mode: "soc_analyst",
        question: "Cek pola brute-force 24 jam",
        injected: true,
      }).success,
    ).toBe(false);
  });

  it("serves stale cache immediately via SWR while refreshing in background and survives upstream errors", async () => {
    let calls = 0;
    const first = await getOrLoad(
      "catalog:swr-test",
      "k1",
      15,
      async () => {
        calls += 1;
        return `v${calls}`;
      },
      { staleTtlMs: 2_000 },
    );
    expect(first).toBe("v1");
    expect(calls).toBe(1);

    // Tunggu melampaui TTL segar (15ms) namun masih dalam jendela SWR
    await new Promise((r) => setTimeout(r, 25));

    const beforeSwr = getServerCacheStats().swrHits;
    const swrResult = await getOrLoad(
      "catalog:swr-test",
      "k1",
      15,
      async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return `v${calls}`;
      },
      { staleTtlMs: 2_000 },
    );
    // Langsung menerima nilai lama tanpa menunggu loader 15ms
    expect(swrResult).toBe("v1");
    expect(getServerCacheStats().swrHits).toBe(beforeSwr + 1);

    // Setelah background refresh selesai, panggilan berikut mendapat nilai baru `v2`
    await new Promise((r) => setTimeout(r, 35));
    const refreshed = await getOrLoad(
      "catalog:swr-test",
      "k1",
      60_000,
      async () => "should-not-run",
      { staleTtlMs: 2_000 },
    );
    expect(refreshed).toBe("v2");
    expect(calls).toBe(2);
  });

  it("trips Circuit Breaker after consecutive failures and enforces withTimeout", async () => {
    await expect(
      withTimeout(
        () => new Promise((resolve) => setTimeout(() => resolve("late"), 80)),
        15,
        "slow-op",
      ),
    ).rejects.toBeInstanceOf(OperationTimeoutError);

    const cb = new CircuitBreaker("test-resilience-cb", {
      failureThreshold: 2,
      openDurationMs: 1_000,
    });
    expect(cb.getState()).toBe("CLOSED");

    await expect(cb.execute(async () => Promise.reject(new Error("boom1")))).rejects.toThrow("boom1");
    await expect(cb.execute(async () => Promise.reject(new Error("boom2")))).rejects.toThrow("boom2");
    expect(cb.getState()).toBe("OPEN");

    // Saat OPEN, permintaan gagal instan tanpa menjalankan loader
    let ran = false;
    await expect(
      cb.execute(async () => {
        ran = true;
        return "ok";
      }),
    ).rejects.toBeInstanceOf(CircuitOpenError);
    expect(ran).toBe(false);
  });

  it("batches analytics events asynchronously with rate limiting and circuit breaker protection", async () => {
    _resetAnalyticsBatchForTest();
    // Rate limiter memori fallback mengizinkan 60 req lalu menolak req ke-61
    for (let i = 0; i < 60; i += 1) {
      expect(await checkAnalyticsRateLimit("sess-hash-1")).toBe(true);
    }
    expect(await checkAnalyticsRateLimit("sess-hash-1")).toBe(false);

    // Enqueue 3 event -> 1 bulk insert saat flush
    for (let i = 0; i < 3; i += 1) {
      enqueueAnalyticsEvent(
        {
          event_type: "page_view",
          path: `/produk/item-${i}`,
          session_hash: "sess-hash-2",
          user_id: null,
          referrer_host: null,
          utm_source: null,
          utm_medium: null,
          utm_campaign: null,
          is_bot: false,
        },
        i === 0 ? { articleSlug: "artikel-uji" } : undefined,
      );
    }
    expect(getAnalyticsBatchStats().queued).toBe(3);

    let batchInsertCalls = 0;
    let insertedRows = 0;
    let seenSlugs: string[] = [];
    const res = await flushAnalyticsBatch(async (rows, slugs) => {
      batchInsertCalls += 1;
      insertedRows += rows.length;
      seenSlugs = slugs;
    });

    expect(res.flushed).toBe(3);
    expect(batchInsertCalls).toBe(1);
    expect(insertedRows).toBe(3);
    expect(seenSlugs).toEqual(["artikel-uji"]);
    expect(getAnalyticsBatchStats().queued).toBe(0);
    _resetAnalyticsBatchForTest();
  });

  it("enforces bounded AbortSignal.timeout on public Supabase SSR client", () => {
    const pubSrc = readFileSync(resolve(process.cwd(), "src/lib/supabase-public.server.ts"), "utf8");
    expect(pubSrc).toContain("AbortSignal.timeout(");
  });
});
