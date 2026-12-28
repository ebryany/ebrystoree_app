/**
 * Worker BullMQ terisolasi (`ebrystore-job-worker.service`) untuk pekerjaan asinkron durable:
 * - `ebry-wa-dispatch`: pengiriman notifikasi & gambar struk WhatsApp + retry gagal.
 * - `ebry-email-dispatch`: pengiriman email SMTP transaksional + retry gagal.
 * - `ebry-digiflazz-reconcile`: fulfillment & rekonsiliasi lanjutan transaksi TerasPPOB Digiflazz.
 * - `ebry-telegram-dispatch`: notifikasi pesanan layanan ke Telegram internal.
 *
 * Keamanan & Stabilitas:
 * - Menjalankan graceful shutdown (`SIGTERM` / `SIGINT`) agar job aktif selesai bersih sebelum berhenti.
 * - Konkurensi dibatasi ketat (`1–2`) supaya konsumsi RAM tetap dalam batas `MemoryMax=256M`.
 * - Setiap job yang gagal permanen (DLQ) otomatis dicatat terstruktur & diteruskan ke Sentry bila aktif.
 */
import "dotenv/config";
import { Worker, type Job } from "bullmq";
import { buildBullMqConnectionOptions } from "@/lib/redis.server";
import {
  JOB_QUEUES,
  type DigiflazzJobPayload,
  type EmailDispatchJobPayload,
  type TelegramDispatchJobPayload,
  type WaDispatchJobPayload,
} from "@/lib/job-queue.server";
import { captureServerException, logStructured } from "@/lib/observability.server";

const SERVICE_NAME = "ebrystore-job-worker";
process.env.EBRY_SERVICE_NAME = SERVICE_NAME;

async function handleWaJob(job: Job<WaDispatchJobPayload>): Promise<unknown> {
  const { dispatchWhatsAppOrders, retryFailedWhatsApp } = await import("@/lib/wa-dispatch.server");
  const limit = Math.min(Math.max(1, job.data.limit ?? 15), 40);
  if (job.data.kind === "retry") {
    return retryFailedWhatsApp(limit);
  }
  const sent = await dispatchWhatsAppOrders(limit);
  if (sent.failed > 0 && sent.sent === 0) {
    // Pemicu backoff BullMQ bila seluruh upaya pengiriman sedang gagal (mis. OpenWA sementara down)
    throw new Error(`WA_DISPATCH_BATCH_FAILED:${sent.failed}`);
  }
  return sent;
}

async function handleEmailJob(job: Job<EmailDispatchJobPayload>): Promise<unknown> {
  const { dispatchEmails, retryFailedEmails } = await import("@/lib/email-dispatch.server");
  const limit = Math.min(Math.max(1, job.data.limit ?? 15), 40);
  if (job.data.kind === "retry") {
    return retryFailedEmails(limit);
  }
  const sent = await dispatchEmails(limit);
  if (sent.failed > 0 && sent.sent === 0) {
    throw new Error(`EMAIL_DISPATCH_BATCH_FAILED:${sent.failed}`);
  }
  return sent;
}

async function handleDigiflazzJob(job: Job<DigiflazzJobPayload>): Promise<unknown> {
  const {
    allowDigiflazzRateLimit,
    runDigiflazzReconcileTick,
    triggerDigiflazzFulfillmentForOrder,
  } = await import("@/lib/digiflazz-runtime.server");

  if (job.data.kind === "fulfill" && (job.data.orderId || job.data.paymentId)) {
    return triggerDigiflazzFulfillmentForOrder({
      orderId: job.data.orderId ?? null,
      paymentId: job.data.paymentId ?? null,
    });
  }

  const allowed = await allowDigiflazzRateLimit("worker");
  if (!allowed) {
    return { skipped: "rate_limited" };
  }
  return runDigiflazzReconcileTick(Math.min(Math.max(1, job.data.limit ?? 10), 25));
}

async function handleTelegramJob(_job: Job<TelegramDispatchJobPayload>): Promise<unknown> {
  const { dispatchServiceOrderAlerts } = await import("@/lib/telegram.server");
  await dispatchServiceOrderAlerts();
  return { ok: true };
}

async function start(): Promise<void> {
  const connection = buildBullMqConnectionOptions();
  if (!connection) {
    logStructured("error", "missing_redis_queue_url", {
      hint: "Set REDIS_QUEUE_URL atau REDIS_URL di /srv/ebrystore/app/.env",
    }, SERVICE_NAME);
    process.exit(1);
  }

  const workers: Worker[] = [
    new Worker(JOB_QUEUES.nataScan, async () => {
      const { scanNataPayments } = await import("@/lib/natagamestore/payment-worker.server");
      return scanNataPayments();
    }, { connection, concurrency: 1 }),
    new Worker<{ orderId: string }>(JOB_QUEUES.nataDispatch, async ({ data }) => {
      const { dispatchNataOrderToDigiflazz } = await import("@/lib/natagamestore/digiflazz.server");
      const result = await dispatchNataOrderToDigiflazz(data.orderId);
      return { status: result.status };
    }, { connection, concurrency: 2 }),
    new Worker<WaDispatchJobPayload>(JOB_QUEUES.waDispatch, handleWaJob, {
      connection,
      concurrency: 1,
      limiter: { max: 8, duration: 10_000 },
    }),
    new Worker<EmailDispatchJobPayload>(JOB_QUEUES.emailDispatch, handleEmailJob, {
      connection,
      concurrency: 2,
      limiter: { max: 15, duration: 10_000 },
    }),
    new Worker<DigiflazzJobPayload>(JOB_QUEUES.digiflazzReconcile, handleDigiflazzJob, {
      connection,
      concurrency: 1,
      limiter: { max: 4, duration: 10_000 },
    }),
    new Worker<TelegramDispatchJobPayload>(JOB_QUEUES.telegramDispatch, handleTelegramJob, {
      connection,
      concurrency: 1,
    }),
  ];

  for (const w of workers) {
    w.on("completed", (job) => {
      logStructured(
        "info",
        "job_completed",
        { queue: w.name, jobId: job.id, name: job.name, attemptsMade: job.attemptsMade },
        SERVICE_NAME,
      );
    });

    w.on("failed", (job, err) => {
      const maxAttempts = job?.opts?.attempts ?? 1;
      const exhausted = Boolean(job && job.attemptsMade >= maxAttempts);
      if (exhausted) {
        captureServerException(err, {
          service: SERVICE_NAME,
          jobName: `${w.name}:${job?.name ?? "unknown"}`,
          jobId: job?.id,
          tags: { dlq: "true", queue: w.name },
          extra: { attemptsMade: job?.attemptsMade, maxAttempts },
        });
      } else {
        logStructured(
          "warn",
          "job_retry_scheduled",
          {
            queue: w.name,
            jobId: job?.id,
            attemptsMade: job?.attemptsMade ?? 0,
            maxAttempts,
            message: err.message,
          },
          SERVICE_NAME,
        );
      }
    });

    w.on("error", (err) => {
      logStructured("warn", "worker_connection_error", { queue: w.name, message: err.message }, SERVICE_NAME);
    });
  }

  const connInfo = connection as { host?: string; port?: number };
  logStructured(
    "info",
    "job_worker_started",
    {
      queues: workers.map((w) => w.name),
      host: connInfo.host ?? "127.0.0.1",
      port: connInfo.port ?? 6379,
    },
    SERVICE_NAME,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logStructured("info", "job_worker_stopping", { signal }, SERVICE_NAME);
    await Promise.all(workers.map((w) => w.close().catch(() => {})));
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

void start().catch((err) => {
  captureServerException(err, { service: SERVICE_NAME, tags: { fatal: "true" } });
  process.exit(1);
});
