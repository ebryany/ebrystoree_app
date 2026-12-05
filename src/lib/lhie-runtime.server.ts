import { createHash } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptSecret, encryptionReady } from "./crypto.server";
import { runLhieJob, type LhieJobStore } from "./lhie-fulfillment.server";
import { createLhieStoreClient, LhieStoreError } from "./lhie-store.server";

const lease = z.object({
  lease: z.string().uuid(),
  attempts: z.number().int().positive(),
  lhie_product_id: z.string(),
});
const job = z.discriminatedUnion("state", [
  lease.extend({
    state: z.literal("approved"),
    purchase_body: z.string(),
    purchase_key: z.string().uuid(),
  }),
  lease.extend({ state: z.literal("processing"), supplier_order_id: z.string().uuid() }),
]);
const mapping = z.object({
  product_id: z.string().uuid(),
  lhie_product_id: z.string(),
  max_cost_idr: z.string(),
});
const nextWork = z.object({
  order_id: z.string().uuid().nullable(),
  order_state: z.enum(["awaiting_approval", "approved", "processing"]).nullable().optional(),
  mapping: mapping.nullable(),
  mappings: z.array(mapping).optional(),
});
const autoCandidate = z.object({
  order_id: z.string().uuid(),
  state: z.enum(["awaiting_approval", "approved", "processing"]),
  lhie_product_id: z.string(),
  max_cost_idr: z.string(),
  auto_approve: z.boolean(),
  auto_approve_max_idr: z.string().nullable(),
  generation: z.string().uuid(),
});
const credentialsRow = z.object({
  enabled: z.boolean(),
  api_key_enc: z.string().nullable(),
  has_key: z.boolean(),
  updated_at: z.string().nullable(),
});

function lhieJobStore(_credential: string): LhieJobStore {
  return {
    async claim(_order_id) {
      const { data, error } = await supabaseAdmin.rpc("claim_lhie_job", { _order_id, _credential });
      if (error) throw new Error("LHIE_JOB_CLAIM_FAILED");
      return data === null ? null : job.parse(data);
    },
    async beginPurchase(_order_id, _lease) {
      const { data, error } = await supabaseAdmin.rpc("begin_lhie_purchase", { _order_id, _lease });
      if (error) throw new Error("LHIE_DISPATCH_CHECK_FAILED");
      return data === true;
    },
    async finish(args) {
      const { data, error } = await supabaseAdmin.rpc("finish_lhie_job", args);
      if (error) throw new Error("LHIE_JOB_WRITE_FAILED");
      return data === true;
    },
  };
}

export async function readLhieCredentials() {
  const { data, error } = await supabaseAdmin.rpc("lhie_read_credentials");
  if (error) throw new Error("LHIE_CREDENTIALS_UNAVAILABLE");
  return credentialsRow.parse(data);
}

export async function configuredLhieClient() {
  if (!encryptionReady()) return null;
  const creds = await readLhieCredentials();
  if (!creds.enabled || !creds.api_key_enc) return null;
  const key = decryptSecret(creds.api_key_enc);
  if (!key || key !== key.trim() || /\s/.test(key)) return null;
  return {
    client: createLhieStoreClient(key),
    fingerprint: createHash("sha256")
      .update("ebrystore:lhie:credential:v1:")
      .update(key)
      .digest("hex"),
  };
}

export async function allowLhieRequest(kind: "worker" | "admin" | "order") {
  const { data, error } = await supabaseAdmin.rpc("check_rate_limit", {
    _bucket: `supplier.lhie.${kind}`,
    _subject: "platform-reseller",
    _limit: kind === "worker" ? 1 : kind === "admin" ? 6 : 20,
    _window_seconds: 60,
  });
  if (error) throw new Error("LHIE_LIMIT_UNAVAILABLE");
  return z.object({ allowed: z.boolean() }).parse(data).allowed;
}

export function purchasableIdr(
  product: Awaited<ReturnType<ReturnType<typeof createLhieStoreClient>["product"]>>,
) {
  const quote = product.quotes.find((entry) => entry.currency === "IDR");
  return product.stock.is_available &&
    product.stock.quantity_available &&
    product.stock.available !== 0 &&
    quote?.eligible &&
    quote.total &&
    /^[1-9][0-9]{0,18}$/.test(quote.total)
    ? quote.total
    : null;
}

export async function checkAndRecordLhieAvailability(
  client: ReturnType<typeof createLhieStoreClient>,
  item: { product_id: string; lhie_product_id: string; max_cost_idr: string },
) {
  const checkedAt = new Date().toISOString();
  let available = false;
  let total: string | null = null;
  let stockAvailable: number | undefined;
  let upstreamFailed = false;
  try {
    const product = await client.product(item.lhie_product_id);
    stockAvailable = product.stock.available ?? undefined;
    total = purchasableIdr(product);
    available = total !== null && BigInt(total) <= BigInt(item.max_cost_idr);
  } catch (error) {
    if (!(error instanceof LhieStoreError)) throw error;
    upstreamFailed = true;
  }
  const { error: writeError } = await supabaseAdmin.rpc("lhie_record_availability", {
    _product_id: item.product_id,
    _lhie_product_id: item.lhie_product_id,
    _max_cost_idr: item.max_cost_idr,
    _available: available,
    _checked_at: checkedAt,
    _stock_available: stockAvailable,
  });
  if (writeError) throw new Error("LHIE_AVAILABILITY_WRITE_FAILED");
  return { available, total, checkedAt, upstreamFailed };
}

export type LhieCatalogSnapshotItem = {
  lhie_product_id: string;
  name: string;
  plan_label: string | null;
  stock_available: number | null;
  is_available: boolean;
  quantity_available: boolean;
  idr_eligible: boolean;
  idr_total: string | null;
  usd_total: string | null;
};

export async function fetchAllLhieCatalog(
  client: ReturnType<typeof createLhieStoreClient>,
): Promise<LhieCatalogSnapshotItem[]> {
  const byId = new Map<string, LhieCatalogSnapshotItem>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;

  for (let page = 0; page < 15; page += 1) {
    const res = await client.catalog(cursor);
    for (const product of res.data) {
      const idrQuote = product.quotes.find((entry) => entry.currency === "IDR");
      const usdQuote = product.quotes.find((entry) => entry.currency === "USD");
      const validIdrTotal =
        idrQuote?.eligible && idrQuote.total && /^[1-9][0-9]{0,18}$/.test(idrQuote.total)
          ? idrQuote.total
          : null;
      byId.set(product.id, {
        lhie_product_id: product.id,
        name: product.name,
        plan_label: product.plan_label ?? null,
        stock_available: product.stock.available ?? null,
        is_available: product.stock.is_available,
        quantity_available: product.stock.quantity_available,
        idr_eligible: Boolean(idrQuote?.eligible),
        idr_total: validIdrTotal,
        usd_total: usdQuote?.eligible ? (usdQuote.total ?? null) : null,
      });
    }
    const nextCursor = res.pagination.next_cursor;
    if (!res.pagination.has_more || !nextCursor || seenCursors.has(nextCursor)) {
      break;
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  return Array.from(byId.values());
}

type LhieConnection = NonNullable<Awaited<ReturnType<typeof configuredLhieClient>>>;

async function deferAutoApprove(orderId: string, reason: string, retryAfter: number) {
  await supabaseAdmin.rpc("lhie_defer_auto_approve", {
    _order_id: orderId,
    _reason: reason,
    _retry_after: retryAfter,
  });
}

const FAST_DELIVERY_POLL_DELAYS_MS = [1000, 1500, 2000, 2500];

async function runLhieOrderToDelivery(orderId: string, connection: LhieConnection) {
  const store = lhieJobStore(connection.fingerprint);
  const pollOptions = process.env.VITEST
    ? undefined
    : { deliveryPollDelaysMs: FAST_DELIVERY_POLL_DELAYS_MS };
  const first = await runLhieJob(orderId, store, connection.client, undefined, pollOptions);
  if (first !== "purchased") {
    if (first === "ready") {
      void import("./wa-dispatch.server")
        .then(({ dispatchWhatsAppOrders }) => dispatchWhatsAppOrders(5))
        .catch(() => {});
    }
    return first;
  }
  const second = await runLhieJob(orderId, store, connection.client, undefined, pollOptions);
  if (second === "ready") {
    void import("./wa-dispatch.server")
      .then(({ dispatchWhatsAppOrders }) => dispatchWhatsAppOrders(5))
      .catch(() => {});
  }
  return second === "ready" || second === "review" ? second : "purchased";
}

export async function fulfillLhieOrder(
  target: { orderId?: string; paymentId?: string },
  existingConnection?: LhieConnection,
) {
  if (!target.orderId && !target.paymentId) return "skipped";
  const { data, error } = await supabaseAdmin.rpc("lhie_get_auto_candidate", {
    _order_id: target.orderId,
    _payment_id: target.paymentId,
  });
  if (error || !data) return "skipped";
  const parsed = autoCandidate.safeParse(data);
  if (!parsed.success) return "skipped";
  const candidate = parsed.data;

  const connection = existingConnection ?? (await configuredLhieClient());
  if (!connection) return "disabled";

  if (!existingConnection) {
    if (!(await allowLhieRequest("order"))) return "throttled";
  }

  if (candidate.state === "awaiting_approval") {
    if (!candidate.auto_approve) return "skipped";
    let total: string | null = null;
    try {
      const product = await connection.client.product(candidate.lhie_product_id);
      total = purchasableIdr(product);
    } catch (err) {
      if (!(err instanceof LhieStoreError)) throw err;
      const transient =
        err.status === 429 ||
        err.status === 503 ||
        err.code === "transport" ||
        err.code === "api_maintenance" ||
        err.code === "temporarily_unavailable";
      await deferAutoApprove(
        candidate.order_id,
        err.code,
        transient ? Math.max(60, err.retryAfterSeconds ?? 60) : 600,
      );
      return transient ? "retry" : "deferred";
    }

    if (!total) {
      await deferAutoApprove(candidate.order_id, "stock_conflict", 600);
      return "deferred";
    }
    if (BigInt(total) > BigInt(candidate.max_cost_idr)) {
      await deferAutoApprove(candidate.order_id, "price_changed", 600);
      return "deferred";
    }
    if (candidate.auto_approve_max_idr && BigInt(total) > BigInt(candidate.auto_approve_max_idr)) {
      await deferAutoApprove(candidate.order_id, "auto_approve_cap_exceeded", 3600);
      return "deferred";
    }

    const { data: approved, error: approveError } = await supabaseAdmin.rpc(
      "lhie_auto_approve_purchase",
      {
        _order_id: candidate.order_id,
        _amount_idr: total,
        _credential: connection.fingerprint,
        _generation: candidate.generation,
      },
    );
    if (approveError || approved !== true) return "skipped";
  }

  return runLhieOrderToDelivery(candidate.order_id, connection);
}

export async function triggerLhieAutoFulfillment(target: { orderId?: string; paymentId?: string }) {
  if (process.env.VITEST) return "skipped";
  try {
    return await fulfillLhieOrder(target);
  } catch (err) {
    console.error(
      "[lhie] auto-fulfillment deferred:",
      err instanceof Error ? err.message : "unknown",
    );
    return "deferred";
  }
}

export async function runLhieTick(connection: LhieConnection) {
  const { client } = connection;
  const { data, error } = await supabaseAdmin.rpc("lhie_next_work");
  if (error) throw new Error("LHIE_QUEUE_UNAVAILABLE");
  const work = nextWork.parse(data);
  const result = work.order_id
    ? work.order_state === "awaiting_approval"
      ? await fulfillLhieOrder({ orderId: work.order_id }, connection)
      : await runLhieOrderToDelivery(work.order_id, connection)
    : "idle";
  const activeMappings = work.mappings ?? (work.mapping ? [work.mapping] : []);
  if (activeMappings.length > 1) {
    try {
      const items = await fetchAllLhieCatalog(client);
      const { error: snapError } = await supabaseAdmin.rpc("lhie_save_catalog_snapshot", {
        _items: items,
        _replace: true,
      });
      if (snapError) throw new Error("LHIE_AVAILABILITY_WRITE_FAILED");
    } catch (err) {
      if (!(err instanceof LhieStoreError)) throw err;
      if (work.mapping) {
        await checkAndRecordLhieAvailability(client, work.mapping);
      }
    }
  } else if (work.mapping) {
    await checkAndRecordLhieAvailability(client, work.mapping);
  }
  return result;
}

export async function ensureLhieProductFreshness(productId: string): Promise<boolean> {
  try {
    const { data, error } = await supabaseAdmin.rpc("lhie_stale_mapping", {
      _product_id: productId,
    });
    if (error || !data) return false;
    const stale = mapping.safeParse(data);
    if (!stale.success) return false;
    const connection = await configuredLhieClient();
    if (!connection) return false;
    if (!(await allowLhieRequest("worker"))) return false;
    await checkAndRecordLhieAvailability(connection.client, stale.data);
    return true;
  } catch {
    return false;
  }
}

export async function readLhieCode(buyerId: string, entitlementId: string) {
  const { data, error } = await supabaseAdmin.rpc("read_lhie_delivery", {
    _buyer_id: buyerId,
    _entitlement_id: entitlementId,
  });
  if (error || !data) return null;
  return decryptSecret(data);
}
