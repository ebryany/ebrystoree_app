import { encryptSecret } from "./crypto.server";
import { createLhieStoreClient, LhieStoreError } from "./lhie-store.server";

type Supplier = Pick<ReturnType<typeof createLhieStoreClient>, "purchase" | "status" | "delivery">;

export type LhieJob = { lease: string; attempts: number; lhie_product_id: string } & (
  | { state: "approved"; purchase_body: string; purchase_key: string }
  | { state: "processing"; supplier_order_id: string }
);

export type LhieJobResult =
  | { _result: "purchased"; _supplier_order_id: string; _invoice: string }
  | { _result: "ready"; _supplier_order_id: string; _unit_id: string; _ciphertext: string }
  | { _result: "retry" | "review"; _reason: string; _retry_after?: number }
  | { _result: "price_changed" };

export type LhieJobStore = {
  claim: (orderId: string) => Promise<LhieJob | null>;
  beginPurchase: (orderId: string, lease: string) => Promise<boolean>;
  finish: (args: LhieJobResult & { _order_id: string; _lease: string }) => Promise<boolean>;
};

const attemptLimit = (job: LhieJob) => (job.state === "approved" ? 6 : 24);

export type RunLhieJobOptions = {
  deliveryPollDelaysMs?: number[];
};

const waitMs = (ms: number) =>
  ms <= 0 ? Promise.resolve() : new Promise<void>((resolve) => setTimeout(resolve, ms));

function retry(job: LhieJob, reason: string, retryAfter = 0): LhieJobResult {
  if (job.attempts >= attemptLimit(job)) return { _result: "review", _reason: reason };
  const baseDelay =
    reason === "delivery_pending" && job.attempts <= 3
      ? 10
      : Math.min(900, 30 * 2 ** (job.attempts - 1));
  return {
    _result: "retry",
    _reason: reason,
    _retry_after: Math.max(retryAfter, baseDelay),
  };
}

async function runClaim(
  job: LhieJob,
  lhie: Supplier,
  encrypt: typeof encryptSecret,
  deliveryPollDelaysMs: number[],
): Promise<LhieJobResult> {
  if (job.attempts > attemptLimit(job)) return { _result: "review", _reason: "attempt_limit" };
  if (job.state === "approved") {
    const purchase = await lhie.purchase(job.purchase_body, job.purchase_key);
    return {
      _result: "purchased",
      _supplier_order_id: purchase.id,
      _invoice: purchase.invoice_number,
    };
  }

  const id = job.supplier_order_id;
  for (let check = 0; ; check += 1) {
    const status = await lhie.status(id);
    if (
      status.refund.state !== "none" ||
      status.fulfillment.review_required ||
      ["review", "refunded"].includes(status.fulfillment.state) ||
      status.payment_status !== "paid"
    ) {
      return { _result: "review", _reason: "supplier_lifecycle_hold" };
    }
    if (status.delivery.available && status.delivery.state === "ready") {
      const delivery = await lhie.delivery(id);
      if (
        delivery.progress.review_required ||
        ["review", "refunded"].includes(delivery.progress.state)
      ) {
        return { _result: "review", _reason: "supplier_lifecycle_hold" };
      }
      if (delivery.state === "ready" && delivery.progress.state === "complete") {
        const unit = delivery.units[0];
        if (
          delivery.pagination.has_more ||
          delivery.pagination.next_cursor !== null ||
          delivery.progress.ordered_units !== 1 ||
          delivery.progress.released_units !== 1 ||
          !unit ||
          unit.product_id !== job.lhie_product_id ||
          !unit.text.trim()
        ) {
          return { _result: "review", _reason: "unexpected_delivery" };
        }
        const encrypted = encrypt(unit.text);
        if (!encrypted) return { _result: "review", _reason: "delivery_encryption_unavailable" };
        return {
          _result: "ready",
          _supplier_order_id: id,
          _unit_id: unit.id,
          _ciphertext: encrypted,
        };
      }
    }

    if (check >= deliveryPollDelaysMs.length) {
      return retry(job, "delivery_pending");
    }
    await waitMs(deliveryPollDelaysMs[check]);
  }
}

export async function runLhieJob(
  orderId: string,
  store: LhieJobStore,
  lhie: Supplier,
  encrypt = encryptSecret,
  options?: RunLhieJobOptions,
) {
  const job = await store.claim(orderId);
  if (!job) return "skipped";
  if (
    job.state === "approved" &&
    job.attempts <= attemptLimit(job) &&
    !(await store.beginPurchase(orderId, job.lease))
  )
    return "skipped";

  let result: LhieJobResult;
  try {
    result = await runClaim(job, lhie, encrypt, options?.deliveryPollDelaysMs ?? []);
  } catch (error) {
    if (!(error instanceof LhieStoreError)) throw error;
    if (job.state === "approved" && error.status === 409 && error.code === "price_changed") {
      result = { _result: "price_changed" };
    } else if (
      error.status === 429 ||
      error.status === 503 ||
      error.code === "transport" ||
      (error.status === 409 && error.code === "in_progress")
    ) {
      result = retry(job, error.code, error.retryAfterSeconds);
    } else {
      result = { _result: "review", _reason: error.code };
    }
  }

  const finished = await store.finish({ _order_id: orderId, _lease: job.lease, ...result });
  return finished ? result._result : "skipped";
}
