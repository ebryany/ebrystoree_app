import { z } from "zod";

const BASE_URL = "https://lhiestore.web.id/api/v1";
const positiveId = z
  .string()
  .regex(/^[1-9][0-9]*$/)
  .max(40);
const orderId = z.string().uuid();
const idr = z
  .string()
  .regex(/^(0|[1-9][0-9]*)$/)
  .max(19);
const positiveIdr = idr.refine((value) => value !== "0");
const pagination = z.object({ next_cursor: z.string().max(512).nullable(), has_more: z.boolean() });
const quote = z.object({
  currency: z.enum(["IDR", "USD"]),
  eligible: z.boolean(),
  total: z.string().max(30).nullable(),
});
const product = z.object({
  id: positiveId,
  name: z.string(),
  quantity: z.literal(1),
  plan_label: z.string().nullable(),
  stock: z.object({
    available: z.number().int().nonnegative().nullable(),
    is_available: z.boolean(),
    quantity_available: z.boolean(),
  }),
  quotes: z.array(quote).length(2),
  manual_support: z.object({}).optional(),
});
const createOrderBody = z
  .object({
    product_id: positiveId,
    quantity: z.literal(1),
    preference: z.literal("idr_only"),
    expected_totals: z.object({ IDR: positiveIdr }).strict(),
  })
  .strict();
const purchase = z.object({
  id: orderId,
  invoice_number: z.string(),
  currency: z.literal("IDR"),
  amount: positiveIdr,
  quantity: z.literal(1),
  product: z.object({ id: positiveId }),
});
const progress = z.object({
  state: z.enum(["not_ready", "processing", "review", "partial", "complete", "refunded"]),
  review_required: z.boolean(),
  ordered_units: z.number().int().nonnegative(),
  released_units: z.number().int().nonnegative(),
});
const readiness = z.enum(["not_ready", "partial", "ready"]);
const status = z.object({
  id: orderId,
  payment_status: z.enum(["pending", "paid", "failed", "expired", "refunded"]),
  fulfillment: progress,
  delivery: z.object({ available: z.boolean(), state: readiness }),
  refund: z.object({ state: z.enum(["none", "pending", "partial", "refunded"]) }),
});
const unit = z.object({
  id: positiveId,
  product_id: positiveId,
  text: z.string().min(1).max(32_768),
});
const delivery = z.object({
  id: orderId,
  state: readiness,
  progress,
  units: z.array(unit).max(1),
  pagination,
});
const errorCode = z.enum([
  "unauthenticated",
  "insufficient_funds",
  "backend_only",
  "not_found",
  "idempotency_conflict",
  "price_changed",
  "stock_conflict",
  "in_progress",
  "invalid_input",
  "currency_unavailable",
  "quote_unavailable",
  "rate_limited",
  "api_maintenance",
  "temporarily_unavailable",
]);

export class LhieStoreError extends Error {
  constructor(
    readonly code:
      | z.infer<typeof errorCode>
      | "upstream_error"
      | "transport"
      | "invalid_response"
      | "invalid_request",
    readonly status?: number,
    readonly requestId?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(`Lhie Store: ${code}`);
  }
}

export type LhiePurchaseBody = z.infer<typeof createOrderBody>;

export function createLhieStoreClient(key: string, fetcher: typeof fetch = fetch) {
  if (!key.trim() || key !== key.trim() || /\s/.test(key))
    throw new LhieStoreError("invalid_request");

  async function call<T>(
    path: string,
    schema: z.ZodType<T>,
    checkout?: { body: string; key: string },
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetcher(`${BASE_URL}${path}`, {
        method: checkout ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
          ...(checkout
            ? { "Content-Type": "application/json", "Idempotency-Key": checkout.key }
            : {}),
        },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
        body: checkout?.body,
      });
    } catch {
      throw new LhieStoreError("transport");
    }
    const requestId = orderId.safeParse(response.headers.get("X-Request-ID")).data;
    const retryHeader = response.headers.get("Retry-After");
    const retry = retryHeader && /^\d{1,9}$/.test(retryHeader) ? Number(retryHeader) : undefined;
    let raw: string;
    try {
      raw = await response.text();
    } catch {
      throw new LhieStoreError("transport", response.status, requestId, retry);
    }
    let payload: unknown = null;
    try {
      payload = JSON.parse(raw);
    } catch {
      // A readable but malformed response is not evidence of a rejected purchase.
    }
    if (
      (!checkout && response.status !== 200) ||
      (checkout && ![200, 201].includes(response.status))
    ) {
      const error = z.object({ error: z.object({ code: errorCode }) }).safeParse(payload);
      throw new LhieStoreError(
        error.data?.error.code ?? "upstream_error",
        response.status,
        requestId,
        retry,
      );
    }
    const result = schema.safeParse(payload);
    if (!result.success) throw new LhieStoreError("invalid_response", response.status, requestId);
    return result.data;
  }

  return {
    async balance() {
      const wallet = z.object({
        currency: z.literal("IDR"),
        available: z.boolean(),
        frozen: z.boolean(),
        amount: idr.nullable(),
      });
      const result = await call(
        "/balance",
        z.object({ data: z.object({ wallets: z.tuple([wallet, z.unknown()]) }) }),
      );
      return result.data.wallets[0];
    },
    catalog(cursor?: string) {
      if (cursor !== undefined && !/^(0|[1-9][0-9]{0,39})$/.test(cursor))
        throw new LhieStoreError("invalid_request");
      const qs = new URLSearchParams({ quantity: "1", limit: "20" });
      if (cursor !== undefined) qs.set("cursor", cursor);
      return call(`/products?${qs}`, z.object({ data: z.array(product).max(20), pagination }));
    },
    async product(productId: string) {
      if (!positiveId.safeParse(productId).success) throw new LhieStoreError("invalid_request");
      const result = await call(
        `/products/${productId}?quantity=1&currency=IDR`,
        z.object({ data: product }),
      );
      if (result.data.id !== productId) throw new LhieStoreError("invalid_response");
      return result.data;
    },
    async purchase(body: string, key: string) {
      if (!/^[\x21-\x7e]{1,128}$/.test(key) || body.length > 1024)
        throw new LhieStoreError("invalid_request");
      let input: unknown;
      try {
        input = JSON.parse(body);
      } catch {
        throw new LhieStoreError("invalid_request");
      }
      const authorized = createOrderBody.safeParse(input);
      if (!authorized.success) throw new LhieStoreError("invalid_request");
      const result = await call(
        "/orders",
        z.object({ data: purchase, idempotent_replay: z.boolean() }),
        { body, key },
      );
      if (
        result.data.product.id !== authorized.data.product_id ||
        result.data.amount !== authorized.data.expected_totals.IDR
      ) {
        throw new LhieStoreError("invalid_response");
      }
      return result.data;
    },
    async status(id: string) {
      if (!orderId.safeParse(id).success) throw new LhieStoreError("invalid_request");
      const result = await call(`/orders/${id}`, z.object({ data: status }));
      if (result.data.id !== id) throw new LhieStoreError("invalid_response");
      return result.data;
    },
    async delivery(id: string) {
      if (!orderId.safeParse(id).success) throw new LhieStoreError("invalid_request");
      const result = await call(`/orders/${id}/delivery`, z.object({ data: delivery }));
      if (result.data.id !== id) throw new LhieStoreError("invalid_response");
      return result.data;
    },
  };
}
