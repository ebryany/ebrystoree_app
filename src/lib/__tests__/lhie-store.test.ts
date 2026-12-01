import { describe, expect, it, vi } from "vitest";
import { runLhieJob, type LhieJobStore } from "../lhie-fulfillment.server";
import { createLhieStoreClient } from "../lhie-store.server";

const orderId = "1f6003cd-a8bc-459c-84cb-00356cbadff1";
const localOrder = "20e1b0a4-886b-4092-8004-034ac50d4ef8";
const productId = "12345678900987654321";
const body = `{"product_id":"${productId}", "quantity":1,"preference":"idr_only","expected_totals":{"IDR":"22000"}}`;
const progress = { state: "complete", review_required: false, ordered_units: 1, released_units: 1 };
const order = {
  id: orderId,
  invoice_number: "TEST-001",
  currency: "IDR",
  amount: "22000",
  quantity: 1,
  product: { id: productId },
};
const ready = {
  id: orderId,
  payment_status: "paid",
  fulfillment: progress,
  delivery: { available: true, state: "ready" },
  refund: { state: "none" },
};
const delivery = {
  id: orderId,
  state: "ready",
  progress,
  units: [{ id: "1234", product_id: productId, text: "synthetic-delivery" }],
  pagination: { has_more: false, next_cursor: null },
};
const approved = {
  state: "approved",
  lease: "fixture-lease",
  attempts: 1,
  purchase_key: "fixture-key",
  purchase_body: body,
  lhie_product_id: productId,
} as const;
const processing = {
  state: "processing",
  lease: "fixture-lease",
  attempts: 1,
  supplier_order_id: orderId,
  lhie_product_id: productId,
} as const;

function fixture(job: Awaited<ReturnType<LhieJobStore["claim"]>>) {
  const http = vi.fn<typeof fetch>();
  const client = createLhieStoreClient("fixture-key-not-a-secret", http);
  const claim = vi.fn<LhieJobStore["claim"]>().mockResolvedValue(job);
  const beginPurchase = vi.fn<LhieJobStore["beginPurchase"]>().mockResolvedValue(true);
  const finish = vi.fn<LhieJobStore["finish"]>().mockResolvedValue(true);
  const encrypt = vi.fn().mockReturnValue("synthetic-ciphertext");
  return {
    http,
    client,
    finish,
    encrypt,
    beginPurchase,
    run: () => runLhieJob(localOrder, { claim, beginPurchase, finish }, client, encrypt),
  };
}

describe("Lhie Store pilot", () => {
  it("reads wallet availability and quotes without treating null as zero or exposing USD", async () => {
    const { http, client } = fixture(null);
    http.mockResolvedValueOnce(
      Response.json({
        data: {
          wallets: [
            { currency: "IDR", available: false, frozen: false, amount: null },
            { currency: "USD", amount: "2" },
          ],
        },
      }),
    );
    const product = {
      id: productId,
      name: "Pilot",
      quantity: 1,
      plan_label: null,
      manual_support: {},
      stock: { available: null, is_available: true, quantity_available: true },
      quotes: [
        { currency: "IDR", eligible: true, total: "22000" },
        { currency: "USD", eligible: false, total: null },
      ],
    };
    http.mockResolvedValueOnce(Response.json({ data: product }));
    expect(await client.balance()).toEqual({
      currency: "IDR",
      available: false,
      frozen: false,
      amount: null,
    });
    expect(await client.product(productId)).toEqual(product);
    expect(http.mock.calls[1]?.[0]).toContain(`${productId}?quantity=1&currency=IDR`);
    await expect(client.product("../../orders")).rejects.toMatchObject({ code: "invalid_request" });
    expect(http).toHaveBeenCalledTimes(2);
  });

  it("makes no supplier call before a job can be claimed", async () => {
    const f = fixture(null);
    expect(await f.run()).toBe("skipped");
    expect(f.http).not.toHaveBeenCalled();
  });

  it("skips a purchase when the final local check denies dispatch", async () => {
    const f = fixture(approved);
    f.beginPurchase.mockResolvedValueOnce(false);
    expect(await f.run()).toBe("skipped");
    expect(f.http).not.toHaveBeenCalled();
  });

  it("retries a broken response stream after checkout headers", async () => {
    const f = fixture(approved);
    f.http.mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error("broken fixture stream"));
          },
        }),
        { status: 201 },
      ),
    );
    expect(await f.run()).toBe("retry");
    expect(f.finish.mock.calls[0]?.[0]).toMatchObject({ _reason: "transport" });
  });

  it("uses the persisted bytes and same key after losing the first response", async () => {
    const f = fixture(approved);
    f.http.mockRejectedValueOnce(new Error("secret in upstream cause"));
    f.http.mockResolvedValueOnce(Response.json({ data: order, idempotent_replay: true }));
    expect(await f.run()).toBe("retry");
    expect(await f.run()).toBe("purchased");
    expect(
      f.http.mock.calls.map(([, init]) => [
        init?.body,
        new Headers(init?.headers).get("Idempotency-Key"),
      ]),
    ).toEqual([
      [body, approved.purchase_key],
      [body, approved.purchase_key],
    ]);
    expect(f.http.mock.calls[0]?.[1]).toMatchObject({ redirect: "error", cache: "no-store" });
    expect(f.finish.mock.calls[0]?.[0]).toMatchObject({ _reason: "transport" });
    expect(f.finish.mock.calls[1]?.[0]).toMatchObject({ _supplier_order_id: orderId });
  });

  it("honors rate-limit delays and goes to review when the retry budget is used", async () => {
    const slow = fixture(approved);
    slow.http.mockResolvedValue(
      Response.json(
        { error: { code: "rate_limited", message: "not logged" } },
        { status: 429, headers: { "Retry-After": "120" } },
      ),
    );
    expect(await slow.run()).toBe("retry");
    expect(slow.finish.mock.calls[0]?.[0]).toMatchObject({ _retry_after: 120 });
    const exhausted = fixture({ ...approved, attempts: 6 });
    exhausted.http.mockResolvedValue(
      Response.json({ error: { code: "temporarily_unavailable" } }, { status: 503 }),
    );
    expect(await exhausted.run()).toBe("review");
  });

  it("requires a new approval after a definite price rejection", async () => {
    const f = fixture(approved);
    f.http.mockResolvedValue(Response.json({ error: { code: "price_changed" } }, { status: 409 }));
    expect(await f.run()).toBe("price_changed");
    expect(f.http).toHaveBeenCalledTimes(1);
  });

  it("does not publish if the order becomes held between status and delivery", async () => {
    const f = fixture(processing);
    f.http.mockResolvedValueOnce(Response.json({ data: ready }));
    f.http.mockResolvedValueOnce(
      Response.json({
        data: {
          ...delivery,
          state: "not_ready",
          units: [],
          progress: { ...progress, state: "review", review_required: true, released_units: 0 },
        },
      }),
    );
    expect(await f.run()).toBe("review");
    expect(f.encrypt).not.toHaveBeenCalled();
  });

  it("does not read credentials while supplier results are pending", async () => {
    const f = fixture(processing);
    f.http.mockResolvedValueOnce(
      Response.json({ data: { ...ready, delivery: { available: false, state: "not_ready" } } }),
    );
    expect(await f.run()).toBe("retry");
    expect(f.http).toHaveBeenCalledTimes(1);
    expect(f.finish.mock.calls[0]?.[0]).toMatchObject({
      _result: "retry",
      _reason: "delivery_pending",
      _retry_after: 10,
    });
  });

  it("polls briefly within the same lease when Lhie takes 1-2s to release delivery", async () => {
    const f = fixture(processing);
    f.http.mockResolvedValueOnce(
      Response.json({ data: { ...ready, delivery: { available: false, state: "not_ready" } } }),
    );
    f.http.mockResolvedValueOnce(Response.json({ data: ready }));
    f.http.mockResolvedValueOnce(Response.json({ data: delivery }));
    const res = await runLhieJob(
      localOrder,
      {
        claim: vi.fn().mockResolvedValue(processing),
        beginPurchase: f.beginPurchase,
        finish: f.finish,
      },
      f.client,
      f.encrypt,
      { deliveryPollDelaysMs: [0, 0] },
    );
    expect(res).toBe("ready");
    expect(f.http).toHaveBeenCalledTimes(3);
    expect(f.finish.mock.calls[0]?.[0]).toMatchObject({
      _result: "ready",
      _unit_id: "1234",
      _ciphertext: "synthetic-ciphertext",
    });
  });

  it("stores only encrypted delivery, and does not report ready if the write is refused", async () => {
    const f = fixture(processing);
    f.http.mockResolvedValueOnce(Response.json({ data: ready }));
    f.http.mockResolvedValueOnce(Response.json({ data: delivery }));
    f.finish.mockResolvedValueOnce(false);
    expect(await f.run()).toBe("skipped");
    expect(f.encrypt).toHaveBeenCalledWith("synthetic-delivery");
    expect(f.finish.mock.calls[0]?.[0]).toEqual({
      _order_id: localOrder,
      _lease: processing.lease,
      _result: "ready",
      _supplier_order_id: orderId,
      _unit_id: "1234",
      _ciphertext: "synthetic-ciphertext",
    });
  });
});
