import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { enforceRateLimit } from "./rate-limit.server";

type Ctx = { supabase: any; userId: string };

const authz = () => import("./authz.server");

const FLUSHABLE_NAMESPACES = ["catalog", "terasppob", "mobile", "tx-settings", "all_public"] as const;
const RETRYABLE_QUEUES = [
  "ebry-wa-dispatch",
  "ebry-email-dispatch",
  "ebry-digiflazz-reconcile",
  "ebry-telegram-dispatch",
] as const;

/**
 * Snapshot kesehatan infrastruktur runtime:
 * Valkey Cache L1/L2, 4 antrean BullMQ + DLQ tersanitasi, memori worker,
 * status Sentry, dan telemetri 24 jam gateway QRIS.
 */
export const getAdminRuntimeOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    try {
      await (await authz()).assertPermission(ctx, "audit_logs.view");
    } catch {
      return { forbidden: true as const, permission: "audit_logs.view" };
    }

    const [
      { getRedisCacheHealth },
      { getServerCacheStats },
      { getJobQueueHealthSnapshot, JOB_QUEUES, listFailedQueueJobs },
      { getSentryStatus },
      { getInMemoryGatewaySnapshots },
      { loadPaymentMethods },
      { supabaseAdmin },
    ] = await Promise.all([
      import("./redis.server"),
      import("./server-cache.server"),
      import("./job-queue.server"),
      import("./observability.server"),
      import("./payment-gateway-health.server"),
      import("./transaction.server"),
      import("@/integrations/supabase/client.server"),
    ]);

    const since24h = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
    const sbAdmin = supabaseAdmin as any;

    const [queueHealth, failedLists, methods, payments24h, topups24h] = await Promise.all([
      getJobQueueHealthSnapshot(),
      Promise.all(
        Object.values(JOB_QUEUES).map(async (qName) => ({
          queue: qName,
          items: await listFailedQueueJobs(qName, 10),
        })),
      ),
      loadPaymentMethods().catch(() => ({
        qris: false,
        sennpayy: false,
        sennpayyTopup: false,
        digitalpedia: false,
        digitalpediaTopup: false,
        shopeepay: false,
        shopeepayQris: false,
        shopeepayQrisTopup: false,
        shopeepayQrisMaxAmount: 500_000,
        manual: false,
      })),
      sbAdmin
        .from("payments")
        .select("provider, status")
        .gte("created_at", since24h)
        .limit(1000)
        .then((r: any) => (Array.isArray(r.data) ? r.data : []))
        .catch(() => []),
      sbAdmin
        .from("credit_topups")
        .select("provider, status")
        .gte("created_at", since24h)
        .limit(1000)
        .then((r: any) => (Array.isArray(r.data) ? r.data : []))
        .catch(() => []),
    ]);

    const gateway24h: Record<
      string,
      { paid: number; pending: number; failed: number; total: number }
    > = {
      shopeepay_qris: { paid: 0, pending: 0, failed: 0, total: 0 },
      digitalpedia: { paid: 0, pending: 0, failed: 0, total: 0 },
      sennpayy: { paid: 0, pending: 0, failed: 0, total: 0 },
      sumopod: { paid: 0, pending: 0, failed: 0, total: 0 },
      shopeepay: { paid: 0, pending: 0, failed: 0, total: 0 },
    };

    const normalizeProvider = (raw: unknown): string | null => {
      const p = String(raw ?? "").toLowerCase();
      if (p === "shopeepay_qris") return "shopeepay_qris";
      if (p.includes("digitalpedia")) return "digitalpedia";
      if (p.includes("sennpayy")) return "sennpayy";
      if (p.includes("shopeepay")) return "shopeepay";
      if (p.includes("sumopod") || p === "qris") return "sumopod";
      return null;
    };

    for (const row of [...payments24h, ...topups24h]) {
      const key = normalizeProvider(row?.provider);
      if (!key || !gateway24h[key]) continue;
      const st = String(row?.status ?? "").toLowerCase();
      gateway24h[key].total += 1;
      if (st === "paid" || st === "verified" || st === "completed") gateway24h[key].paid += 1;
      else if (st === "failed" || st === "expired" || st === "cancelled" || st === "rejected") {
        gateway24h[key].failed += 1;
      } else {
        gateway24h[key].pending += 1;
      }
    }

    const mem = process.memoryUsage();
    const sentry = getSentryStatus();
    const runtimeSamples = getInMemoryGatewaySnapshots();

    const gateways = runtimeSamples.map((sample) => {
      const dbStats = gateway24h[sample.provider] ?? { paid: 0, pending: 0, failed: 0, total: 0 };
      const enabled =
        sample.provider === "shopeepay_qris"
          ? Boolean(methods.shopeepayQris || methods.shopeepayQrisTopup)
          : sample.provider === "digitalpedia"
            ? Boolean(methods.digitalpedia || methods.digitalpediaTopup)
            : sample.provider === "sennpayy"
              ? Boolean(methods.sennpayy || methods.sennpayyTopup)
              : sample.provider === "sumopod"
                ? Boolean(methods.qris)
                : Boolean(methods.shopeepay);
      return {
        ...sample,
        enabled,
        stats24h: dbStats,
      };
    });

    const failedJobs = failedLists.flatMap((entry) => entry.items);
    const { getPerfTelemetrySnapshot } = await import("./perf-telemetry.server");

    return {
      forbidden: false as const,
      checkedAt: new Date().toISOString(),
      valkeyCache: getRedisCacheHealth(),
      cacheStats: getServerCacheStats(),
      perfTelemetry: getPerfTelemetrySnapshot(),
      queues: queueHealth,
      failedJobs,
      gateways,
      sentry: {
        configured: sentry.configured,
        host: sentry.host,
        environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || "production",
        release: process.env.SENTRY_RELEASE || null,
      },
      process: {
        rssMb: Math.round(mem.rss / (1024 * 1024)),
        heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
        heapTotalMb: Math.round(mem.heapTotal / (1024 * 1024)),
        uptimeSeconds: Math.round(process.uptime()),
        nodeVersion: process.version,
      },
    };
  });

/** Bersihkan namespace cache publik allowlisted secara aman lintas-worker via Valkey Pub/Sub. */
export const flushAdminPublicCache = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ namespace: z.enum(FLUSHABLE_NAMESPACES) }).strict().parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      await (await authz()).assertPermission(ctx, "settings.manage");
    } catch {
      return { ok: false as const, forbidden: true as const, permission: "settings.manage" };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.runtime.cache_flush");
    if (limited) return { ok: false as const, error: limited.error };

    const { clearServerCache } = await import("./server-cache.server");
    const targets =
      data.namespace === "all_public"
        ? ["catalog", "terasppob", "terasppob:pln", "mobile", "tx-settings"]
        : data.namespace === "terasppob"
          ? ["terasppob", "terasppob:pln"]
          : [data.namespace];

    for (const ns of targets) {
      clearServerCache(ns);
    }

    await ctx.supabase.rpc("write_audit_log", {
      _action: "runtime.cache.flush",
      _entity_type: "runtime_cache",
      _entity_id: null,
      _before: null,
      _after: { namespace: data.namespace, targets },
    });

    return { ok: true as const, targets };
  });

/** Coba ulang job gagal (DLQ) pada antrean BullMQ tertentu (teraudit & rate-limited). */
export const retryAdminQueueFailures = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        queue: z.enum(RETRYABLE_QUEUES),
        limit: z.number().int().min(1).max(50).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      await (await authz()).assertPermission(ctx, "settings.manage");
    } catch {
      return { ok: false as const, forbidden: true as const, permission: "settings.manage" };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.runtime.queue_retry");
    if (limited) return { ok: false as const, error: limited.error };

    const { retryFailedQueueJobs } = await import("./job-queue.server");
    const result = await retryFailedQueueJobs(data.queue, data.limit ?? 20);

    await ctx.supabase.rpc("write_audit_log", {
      _action: "runtime.queue.retry_failed",
      _entity_type: "bullmq_queue",
      _entity_id: null,
      _before: null,
      _after: { queue: data.queue, retried: result.retried, failed: result.failed },
    });

    return { ok: true as const, ...result };
  });
