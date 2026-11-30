import { createHash } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptSecret } from "./crypto.server";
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
const nextWork = z.object({ order_id: z.string().uuid().nullable(), mapping: mapping.nullable() });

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

export function configuredLhieClient() {
  const key = process.env["LHIE_STORE_API_KEY"];
  const encryption = process.env["SETTINGS_ENCRYPTION_KEY"]?.trim();
  if (
    process.env["LHIE_STORE_ENABLED"] !== "1" ||
    !key ||
    /\s/.test(key) ||
    !encryption ||
    Buffer.from(encryption, "base64").length !== 32
  )
    return null;
  return {
    client: createLhieStoreClient(key),
    fingerprint: createHash("sha256")
      .update("ebrystore:lhie:credential:v1:")
      .update(key)
      .digest("hex"),
  };
}

export async function allowLhieRequest(kind: "worker" | "admin") {
  const { data, error } = await supabaseAdmin.rpc("check_rate_limit", {
    _bucket: `supplier.lhie.${kind}`,
    _subject: "platform-reseller",
    _limit: kind === "worker" ? 1 : 6,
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

export async function runLhieTick({
  client,
  fingerprint,
}: NonNullable<ReturnType<typeof configuredLhieClient>>) {
  const { data, error } = await supabaseAdmin.rpc("lhie_next_work");
  if (error) throw new Error("LHIE_QUEUE_UNAVAILABLE");
  const work = nextWork.parse(data);
  const result = work.order_id
    ? await runLhieJob(work.order_id, lhieJobStore(fingerprint), client)
    : "idle";
  if (work.mapping) {
    const { product_id, lhie_product_id, max_cost_idr } = work.mapping;
    const checkedAt = new Date().toISOString();
    let available = false;
    try {
      const total = purchasableIdr(await client.product(lhie_product_id));
      available = total !== null && BigInt(total) <= BigInt(max_cost_idr);
    } catch (error) {
      if (!(error instanceof LhieStoreError)) throw error;
    }
    const { error: writeError } = await supabaseAdmin.rpc("lhie_record_availability", {
      _product_id: product_id,
      _lhie_product_id: lhie_product_id,
      _max_cost_idr: max_cost_idr,
      _available: available,
      _checked_at: checkedAt,
    });
    if (writeError) throw new Error("LHIE_AVAILABILITY_WRITE_FAILED");
  }
  return result;
}

export async function readLhieCode(buyerId: string, entitlementId: string) {
  const { data, error } = await supabaseAdmin.rpc("read_lhie_delivery", {
    _buyer_id: buyerId,
    _entitlement_id: entitlementId,
  });
  if (error || !data) return null;
  return decryptSecret(data);
}
