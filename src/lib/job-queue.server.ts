/**
 * Produsen antrean pekerjaan durable berbasis BullMQ di atas Valkey Queue (`REDIS_QUEUE_URL`).
 *
 * Keamanan & Keandalan:
 * - Payload job hanya menyimpan ID/tipe operasi (TIDAK PERNAH menyimpan plaintext kode lisensi,
 *   password akun, nomor HP, atau API key ke Redis).
 * - Deduplikasi via `jobId` mencegah badai antrean saat webhook/checkout serentak.
 * - Timeout enqueue dibatasi 1 detik: bila Valkey Queue belum terkonfigurasi atau tidak siap,
 *   fungsi mengembalikan `false` agar pemanggil segera fallback ke eksekusi inline/cron tanpa kehilangan transaksi.
 */
import { Queue } from "bullmq";
import { buildBullMqConnectionOptions, getRedisQueueUrl } from "./redis.server";
import { logStructured, scrubSensitiveString } from "./observability.server";

export const JOB_QUEUES = {
  nataScan: "nata-qris-scan",
  nataDispatch: "nata-paid-dispatch",
  waDispatch: "ebry-wa-dispatch",
  emailDispatch: "ebry-email-dispatch",
  digiflazzReconcile: "ebry-digiflazz-reconcile",
  telegramDispatch: "ebry-telegram-dispatch",
} as const;

export type JobQueueName = (typeof JOB_QUEUES)[keyof typeof JOB_QUEUES];

export type WaDispatchJobPayload = {
  kind: "orders" | "retry";
  limit?: number;
  orderId?: string | null;
  enqueuedAt: string;
};

export type EmailDispatchJobPayload = {
  kind: "dispatch" | "retry";
  limit?: number;
  orderId?: string | null;
  enqueuedAt: string;
};

export type DigiflazzJobPayload = {
  kind: "fulfill" | "reconcile";
  orderId?: string | null;
  paymentId?: string | null;
  limit?: number;
  enqueuedAt: string;
};

export type TelegramDispatchJobPayload = {
  kind: "service_alerts";
  enqueuedAt: string;
};

const ENQUEUE_TIMEOUT_MS = 1_000;
const queueInstances = new Map<JobQueueName, Queue>();
let lastQueueWarnAt = 0;

function warnThrottled(event: string, err: unknown): void {
  const now = Date.now();
  if (now - lastQueueWarnAt < 30_000) return;
  lastQueueWarnAt = now;
  logStructured("warn", event, {
    message: err instanceof Error ? err.message : String(err),
  });
}

export function isJobQueueConfigured(): boolean {
  return Boolean(getRedisQueueUrl());
}

function getQueue(name: JobQueueName): Queue | null {
  if (!isJobQueueConfigured()) return null;
  const existing = queueInstances.get(name);
  if (existing) return existing;

  const connection = buildBullMqConnectionOptions();
  if (!connection) return null;

  try {
    const q = new Queue(name, {
      connection,
      defaultJobOptions: {
        attempts: name === JOB_QUEUES.digiflazzReconcile ? 6 : 5,
        backoff: {
          type: "exponential",
          delay: name === JOB_QUEUES.digiflazzReconcile ? 10_000 : 5_000,
        },
        removeOnComplete: { count: 200, age: 3_600 },
        removeOnFail: { count: 500, age: 86_400 },
      },
    });
    q.on("error", (err) => warnThrottled(`queue_error_${name}`, err));
    queueInstances.set(name, q);
    return q;
  } catch (err) {
    warnThrottled(`queue_init_${name}`, err);
    return null;
  }
}

async function addJobSafely<T>(
  queueName: JobQueueName,
  jobName: string,
  data: T,
  opts?: { jobId?: string; delay?: number },
): Promise<boolean> {
  const queue = getQueue(queueName);
  if (!queue) return false;

  try {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("ENQUEUE_TIMEOUT")), ENQUEUE_TIMEOUT_MS);
    });
    await Promise.race([
      queue.add(jobName, data, {
        ...(opts?.jobId ? { jobId: opts.jobId } : {}),
        ...(opts?.delay && opts.delay > 0 ? { delay: opts.delay } : {}),
      }),
      timeout,
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
    return true;
  } catch (err) {
    warnThrottled(`queue_enqueue_failed_${queueName}`, err);
    return false;
  }
}

export function scheduleNataScan(delay = 2_000) {
  const slot = Math.ceil((Date.now() + delay) / 1000);
  return addJobSafely(JOB_QUEUES.nataScan, "scan", {}, {
    jobId: `scan-${slot}`, delay: slot * 1000 - Date.now(),
  });
}

export function enqueueNataDispatch(orderId: string) {
  return addJobSafely(JOB_QUEUES.nataDispatch, "dispatch", { orderId }, { jobId: `send-${orderId}` });
}

function timeBucket(windowMs = 5_000): number {
  return Math.floor(Date.now() / windowMs);
}

export async function enqueueWaDispatchJob(params: {
  kind?: "orders" | "retry";
  limit?: number;
  orderId?: string | null;
  delayMs?: number;
} = {}): Promise<boolean> {
  const kind = params.kind ?? "orders";
  const jobId = params.orderId
    ? `wa-${kind}-${params.orderId}`
    : `wa-${kind}-b${timeBucket(5_000)}`;
  const payload: WaDispatchJobPayload = {
    kind,
    limit: params.limit ?? 15,
    orderId: params.orderId ?? null,
    enqueuedAt: new Date().toISOString(),
  };
  return addJobSafely(JOB_QUEUES.waDispatch, kind, payload, {
    jobId,
    delay: params.delayMs,
  });
}

export async function enqueueEmailDispatchJob(params: {
  kind?: "dispatch" | "retry";
  limit?: number;
  orderId?: string | null;
  delayMs?: number;
} = {}): Promise<boolean> {
  const kind = params.kind ?? "dispatch";
  const jobId = params.orderId
    ? `email-${kind}-${params.orderId}`
    : `email-${kind}-b${timeBucket(5_000)}`;
  const payload: EmailDispatchJobPayload = {
    kind,
    limit: params.limit ?? 15,
    orderId: params.orderId ?? null,
    enqueuedAt: new Date().toISOString(),
  };
  return addJobSafely(JOB_QUEUES.emailDispatch, kind, payload, {
    jobId,
    delay: params.delayMs,
  });
}

export async function enqueueDigiflazzReconcileJob(params: {
  kind?: "fulfill" | "reconcile";
  orderId?: string | null;
  paymentId?: string | null;
  limit?: number;
  delayMs?: number;
} = {}): Promise<boolean> {
  const kind = params.kind ?? "reconcile";
  const ref = params.orderId || params.paymentId || `b${timeBucket(10_000)}`;
  const delaySuffix = params.delayMs ? `-d${Math.round(params.delayMs / 1000)}` : "";
  const jobId = `df-${kind}-${ref}${delaySuffix}`;
  const payload: DigiflazzJobPayload = {
    kind,
    orderId: params.orderId ?? null,
    paymentId: params.paymentId ?? null,
    limit: params.limit ?? 10,
    enqueuedAt: new Date().toISOString(),
  };
  return addJobSafely(JOB_QUEUES.digiflazzReconcile, kind, payload, {
    jobId,
    delay: params.delayMs,
  });
}

export async function enqueueTelegramDispatchJob(): Promise<boolean> {
  const payload: TelegramDispatchJobPayload = {
    kind: "service_alerts",
    enqueuedAt: new Date().toISOString(),
  };
  return addJobSafely(JOB_QUEUES.telegramDispatch, "service_alerts", payload, {
    jobId: `tg-alerts-b${timeBucket(5_000)}`,
  });
}

export type QueueCountsSummary = {
  waiting: number;
  active: number;
  delayed: number;
  completed: number;
  failed: number;
};

export async function getJobQueueHealthSnapshot(): Promise<{
  configured: boolean;
  healthy: boolean;
  queues: Record<string, QueueCountsSummary>;
}> {
  if (!isJobQueueConfigured()) {
    return { configured: false, healthy: false, queues: {} };
  }

  const queues: Record<string, QueueCountsSummary> = {};
  let healthy = true;

  for (const name of Object.values(JOB_QUEUES)) {
    const q = getQueue(name);
    if (!q) {
      healthy = false;
      continue;
    }
    try {
      const counts = await Promise.race([
        q.getJobCounts("waiting", "active", "delayed", "completed", "failed"),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("QUEUE_HEALTH_TIMEOUT")), 1_000),
        ),
      ]);
      queues[name] = {
        waiting: counts.waiting ?? 0,
        active: counts.active ?? 0,
        delayed: counts.delayed ?? 0,
        completed: counts.completed ?? 0,
        failed: counts.failed ?? 0,
      };
    } catch {
      healthy = false;
    }
  }

  return { configured: true, healthy, queues };
}

export type FailedQueueJobItem = {
  id: string;
  queue: JobQueueName;
  name: string;
  kind: string | null;
  orderId: string | null;
  attemptsMade: number;
  failedReason: string;
  timestamp: string | null;
  finishedOn: string | null;
};

export async function listFailedQueueJobs(
  queueName: JobQueueName,
  limit = 12,
): Promise<FailedQueueJobItem[]> {
  const q = getQueue(queueName);
  if (!q) return [];
  const cap = Math.max(1, Math.min(limit, 30));
  try {
    const jobs = await Promise.race([
      q.getFailed(0, cap - 1),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("QUEUE_LIST_TIMEOUT")), 1_200),
      ),
    ]);
    return jobs.map((job) => {
      const payload = job.data && typeof job.data === "object" ? (job.data as Record<string, unknown>) : {};
      return {
        id: String(job.id ?? ""),
        queue: queueName,
        name: String(job.name ?? "job"),
        kind: typeof payload.kind === "string" ? payload.kind : null,
        orderId: typeof payload.orderId === "string" ? payload.orderId : null,
        attemptsMade: Number(job.attemptsMade ?? 0),
        failedReason: scrubSensitiveString(String(job.failedReason ?? "Unknown failure")).slice(0, 260),
        timestamp: typeof job.timestamp === "number" ? new Date(job.timestamp).toISOString() : null,
        finishedOn: typeof job.finishedOn === "number" ? new Date(job.finishedOn).toISOString() : null,
      };
    });
  } catch {
    return [];
  }
}

export async function retryFailedQueueJobs(
  queueName: JobQueueName,
  limit = 20,
): Promise<{ retried: number; failed: number }> {
  const q = getQueue(queueName);
  if (!q) return { retried: 0, failed: 0 };
  const cap = Math.max(1, Math.min(limit, 50));
  try {
    const jobs = await Promise.race([
      q.getFailed(0, cap - 1),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("QUEUE_RETRY_TIMEOUT")), 1_500),
      ),
    ]);
    let retried = 0;
    let failed = 0;
    for (const job of jobs) {
      try {
        await job.retry();
        retried += 1;
      } catch {
        failed += 1;
      }
    }
    return { retried, failed };
  } catch {
    return { retried: 0, failed: 0 };
  }
}

export async function closeAllJobQueues(): Promise<void> {
  const closing = Array.from(queueInstances.values()).map((q) => q.close().catch(() => {}));
  queueInstances.clear();
  await Promise.all(closing);
}
