/**
 * Rate limiter cepat (Valkey + fallback memori berbatas) dan Write-Behind Batch Queue
 * berpelindung Circuit Breaker untuk endpoint `POST /api/public/analytics/track`.
 *
 * Masalah yang diatasi:
 * - Sebelumnya setiap page view memicu 2–3 round-trip sinkron ke Supabase
 *   (`auth.getUser` + `rpc check_rate_limit` + `INSERT analytics_events`) sehingga
 *   menahan respons hingga 21–61 detik saat DB padat.
 * - Kini respons `204` dikembalikan dalam <2ms; rate-limit jalan di Valkey (<1ms),
 *   dan event digabung menjadi 1 bulk INSERT setiap 5 detik / 25 event.
 */
import { getCircuitBreaker, withTimeout } from "./circuit-breaker.server";
import { getRedisCacheClient } from "./redis.server";

export interface QueuedAnalyticsRow {
  event_type: string;
  path: string;
  session_hash: string;
  user_id: string | null;
  referrer_host: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  is_bot: boolean;
}

interface PendingAnalyticsItem {
  row: QueuedAnalyticsRow;
  bearer?: string;
  articleSlug?: string;
}

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_LOCAL_RL_KEYS = 4_096;

const MAX_QUEUE_SIZE = 500;
const FLUSH_BATCH_SIZE = 25;
const FLUSH_INTERVAL_MS = 5_000;
const FLUSH_TIMEOUT_MS = 10_000;
const AUTH_RESOLVE_TIMEOUT_MS = 3_000;

const localRateWindow = new Map<string, { count: number; resetAt: number }>();
const queue: PendingAnalyticsItem[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
let shutdownHookRegistered = false;
let droppedOverflowCount = 0;

const analyticsBreaker = getCircuitBreaker("analytics-batch-insert", {
  failureThreshold: 3,
  openDurationMs: 30_000,
});

function checkLocalRateLimit(hash: string): boolean {
  const now = Date.now();
  const current = localRateWindow.get(hash);
  if (!current || now >= current.resetAt) {
    if (localRateWindow.size >= MAX_LOCAL_RL_KEYS && !localRateWindow.has(hash)) {
      // Hapus entri tertua agar memori selalu berbatas
      const oldest = localRateWindow.keys().next().value;
      if (oldest !== undefined) localRateWindow.delete(oldest);
    }
    localRateWindow.set(hash, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  current.count += 1;
  return current.count <= RATE_LIMIT_MAX;
}

/**
 * Rate limiter tetap-jendela (60 req / 60 detik per hash sesi harian) memakai Valkey (<1ms),
 * dengan fallback in-memory berbatas saat Valkey tidak aktif. Nol panggilan PostgreSQL.
 */
export async function checkAnalyticsRateLimit(sessionHash: string): Promise<boolean> {
  const client = getRedisCacheClient();
  if (client && client.status === "ready") {
    try {
      const key = `ebry:rl:analytics:${sessionHash}`;
      const count = await client.incr(key);
      if (count === 1) {
        void client.pexpire(key, RATE_LIMIT_WINDOW_MS).catch(() => {});
      }
      return count <= RATE_LIMIT_MAX;
    } catch {
      // Fallback ke memori lokal bila Valkey timeout
    }
  }
  return checkLocalRateLimit(sessionHash);
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushAnalyticsBatch();
  }, FLUSH_INTERVAL_MS);
  flushTimer.unref?.();
}

function registerShutdownHook(): void {
  if (shutdownHookRegistered || process.env.VITEST) return;
  shutdownHookRegistered = true;
  const onStop = () => {
    void flushAnalyticsBatch();
  };
  process.once("SIGTERM", onStop);
  process.once("SIGINT", onStop);
}

/**
 * Masukkan event analitik tervalidasi ke buffer berbatas untuk ditulis secara massal (write-behind).
 * Jika antrean penuh (500 event) atau Circuit Breaker sedang OPEN, event non-kritis dibuang aman.
 */
export function enqueueAnalyticsEvent(
  row: QueuedAnalyticsRow,
  options?: { bearer?: string; articleSlug?: string },
): boolean {
  registerShutdownHook();
  if (analyticsBreaker.getState() === "OPEN") {
    return false;
  }
  if (queue.length >= MAX_QUEUE_SIZE) {
    queue.shift();
    droppedOverflowCount += 1;
  }
  queue.push({
    row,
    bearer: options?.bearer || undefined,
    articleSlug: options?.articleSlug || undefined,
  });

  if (queue.length >= FLUSH_BATCH_SIZE) {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    void flushAnalyticsBatch();
  } else {
    scheduleFlush();
  }
  return true;
}

export async function flushAnalyticsBatch(
  customInsert?: (rows: QueuedAnalyticsRow[], articleSlugs: string[]) => Promise<void>,
): Promise<{ flushed: number; skippedOpen: boolean }> {
  if (flushing || queue.length === 0) {
    return { flushed: 0, skippedOpen: false };
  }
  if (analyticsBreaker.getState() === "OPEN") {
    queue.length = 0;
    return { flushed: 0, skippedOpen: true };
  }

  flushing = true;
  const batch = queue.splice(0, FLUSH_BATCH_SIZE);

  try {
    const articleSlugs: string[] = [];
    for (const item of batch) {
      if (item.articleSlug) articleSlugs.push(item.articleSlug);
    }

    if (customInsert) {
      await analyticsBreaker.execute(
        () => customInsert(batch.map((b) => b.row), articleSlugs),
        FLUSH_TIMEOUT_MS,
      );
      return { flushed: batch.length, skippedOpen: false };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Verifikasi token opsional secara terdeduplikasi di latar belakang (fail-safe -> null jika gagal/timeout)
    const uniqueBearers = Array.from(
      new Set(batch.map((b) => b.bearer).filter((t): t is string => Boolean(t))),
    );
    const resolvedUsers = new Map<string, string | null>();
    if (uniqueBearers.length > 0) {
      await Promise.all(
        uniqueBearers.slice(0, 10).map(async (token) => {
          try {
            const { data } = await withTimeout(
              () => supabaseAdmin.auth.getUser(token),
              AUTH_RESOLVE_TIMEOUT_MS,
              "analytics-auth-getUser",
            );
            resolvedUsers.set(token, data?.user?.id ?? null);
          } catch {
            resolvedUsers.set(token, null);
          }
        }),
      );
    }

    const rows: QueuedAnalyticsRow[] = batch.map((item) => ({
      ...item.row,
      user_id: item.bearer ? (resolvedUsers.get(item.bearer) ?? item.row.user_id) : item.row.user_id,
    }));

    await analyticsBreaker.execute(async () => {
      const { error } = await supabaseAdmin.from("analytics_events").insert(rows);
      if (error) throw new Error(error.message);
    }, FLUSH_TIMEOUT_MS);

    if (articleSlugs.length > 0) {
      await Promise.allSettled(
        articleSlugs.slice(0, 20).map((slug) =>
          withTimeout(
            async () => {
              await supabaseAdmin.rpc("record_article_view", { _slug: slug });
            },
            FLUSH_TIMEOUT_MS,
            "analytics-article-view",
          ),
        ),
      );
    }

    return { flushed: rows.length, skippedOpen: false };
  } catch (err) {
    console.warn(
      "[analytics:batch] flush dilewati sementara:",
      err instanceof Error ? err.message : String(err),
    );
    return { flushed: 0, skippedOpen: false };
  } finally {
    flushing = false;
    if (queue.length > 0 && analyticsBreaker.getState() !== "OPEN") {
      scheduleFlush();
    }
  }
}

export function getAnalyticsBatchStats() {
  return {
    queued: queue.length,
    droppedOverflowCount,
    circuit: analyticsBreaker.snapshot(),
  };
}

export function _resetAnalyticsBatchForTest(): void {
  queue.length = 0;
  localRateWindow.clear();
  droppedOverflowCount = 0;
  flushing = false;
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  analyticsBreaker.reset();
}
