/**
 * Telemetri performa in-process berbatas (nol dependency tambahan, nol kebocoran PII):
 * - Ring buffer 512 sampel latensi HTTP server (p50/p95/p99 + rute terlambat).
 * - Log terstruktur stdout untuk request lambat (`>= 600ms`).
 * - Ring buffer 512 sampel per metrik Core Web Vitals (LCP, INP, CLS, TTFB) dari pengguna asli (RUM).
 */

export type RumMetricName = "LCP" | "INP" | "CLS" | "TTFB";
export type RumRating = "good" | "needs-improvement" | "poor";

export interface RumSampleInput {
  metric: RumMetricName;
  value: number;
  rating: RumRating;
  path: string;
}

const MAX_SAMPLES = 512;
const SLOW_REQUEST_MS = 600;
const MAX_SLOW_ROUTES = 32;

const httpLatencies: number[] = [];
let slowRequestCount = 0;
const slowRouteStats = new Map<string, { count: number; maxMs: number; totalMs: number }>();

const rumBuckets: Record<RumMetricName, number[]> = {
  LCP: [],
  INP: [],
  CLS: [],
  TTFB: [],
};

const rumRatings: Record<RumMetricName, Record<RumRating, number>> = {
  LCP: { good: 0, "needs-improvement": 0, poor: 0 },
  INP: { good: 0, "needs-improvement": 0, poor: 0 },
  CLS: { good: 0, "needs-improvement": 0, poor: 0 },
  TTFB: { good: 0, "needs-improvement": 0, poor: 0 },
};

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const LONG_SEGMENT_RE = /\/[a-z0-9_-]{24,}/gi;

export function normalizePerfPath(rawPath: string): string {
  const clean = rawPath.split("?")[0].split("#")[0].slice(0, 120) || "/";
  return clean.replace(UUID_RE, ":id").replace(LONG_SEGMENT_RE, "/:slug");
}

function pushBounded(arr: number[], value: number): void {
  if (!Number.isFinite(value) || value < 0) return;
  if (arr.length >= MAX_SAMPLES) arr.shift();
  arr.push(value);
}

function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  const raw = sorted[idx] ?? 0;
  return Math.round(raw * 100) / 100;
}

export function recordServerLatency(input: {
  path: string;
  method: string;
  status: number;
  durationMs: number;
  requestId: string;
}): void {
  const duration = Math.max(0, Math.round(input.durationMs * 10) / 10);
  pushBounded(httpLatencies, duration);

  if (duration >= SLOW_REQUEST_MS) {
    slowRequestCount += 1;
    const normPath = normalizePerfPath(input.path);
    const key = `${input.method} ${normPath}`;
    const prev = slowRouteStats.get(key);
    if (prev) {
      prev.count += 1;
      prev.totalMs += duration;
      if (duration > prev.maxMs) prev.maxMs = duration;
    } else {
      if (slowRouteStats.size >= MAX_SLOW_ROUTES) {
        const oldest = slowRouteStats.keys().next().value;
        if (oldest !== undefined) slowRouteStats.delete(oldest);
      }
      slowRouteStats.set(key, { count: 1, maxMs: duration, totalMs: duration });
    }

    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        service: "ebrystore-web",
        event: "slow_request",
        requestId: input.requestId,
        method: input.method,
        path: normPath,
        status: input.status,
        durationMs: duration,
      }),
    );
  }
}

export function recordClientWebVital(sample: RumSampleInput): void {
  const bucket = rumBuckets[sample.metric];
  if (!bucket) return;
  pushBounded(bucket, sample.value);
  const ratingCounts = rumRatings[sample.metric];
  if (ratingCounts && sample.rating in ratingCounts) {
    ratingCounts[sample.rating] += 1;
  }
}

function summarizeRum(metric: RumMetricName) {
  const values = rumBuckets[metric];
  return {
    samples: values.length,
    p75: percentile(values, 75),
    p95: percentile(values, 95),
    ratings: { ...rumRatings[metric] },
  };
}

export function getPerfTelemetrySnapshot() {
  const topSlowRoutes = Array.from(slowRouteStats.entries())
    .map(([route, s]) => ({
      route,
      count: s.count,
      avgMs: Math.round((s.totalMs / Math.max(1, s.count)) * 10) / 10,
      maxMs: Math.round(s.maxMs * 10) / 10,
    }))
    .sort((a, b) => b.maxMs - a.maxMs)
    .slice(0, 8);

  return {
    http: {
      samples: httpLatencies.length,
      p50Ms: percentile(httpLatencies, 50),
      p95Ms: percentile(httpLatencies, 95),
      p99Ms: percentile(httpLatencies, 99),
      slowCount: slowRequestCount,
      slowThresholdMs: SLOW_REQUEST_MS,
      topSlowRoutes,
    },
    rum: {
      lcp: summarizeRum("LCP"),
      inp: summarizeRum("INP"),
      cls: summarizeRum("CLS"),
      ttfb: summarizeRum("TTFB"),
    },
  };
}

/** Hanya untuk pengujian unit deterministik. */
export function _resetPerfTelemetryForTest(): void {
  httpLatencies.length = 0;
  slowRequestCount = 0;
  slowRouteStats.clear();
  for (const key of Object.keys(rumBuckets) as RumMetricName[]) {
    rumBuckets[key].length = 0;
    rumRatings[key] = { good: 0, "needs-improvement": 0, poor: 0 };
  }
}
