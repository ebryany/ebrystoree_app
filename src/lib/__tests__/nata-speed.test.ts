import { expect, it, vi } from "vitest";
import { candidateAmounts, nataPollMs } from "../natagamestore/payment-poll";
import { singleCheck } from "../natagamestore/qris.server";
import { scanNataPayments } from "../natagamestore/payment-worker.server";

const mocks = vi.hoisted(() => ({
  set: vi.fn(),
  get: vi.fn(),
  eval: vi.fn(async () => 1),
  list: vi.fn(),
  verify: vi.fn(),
  send: vi.fn(async () => true),
  schedule: vi.fn(async () => true),
}));
vi.mock("../redis.server", () => ({
  onRemoteCacheInvalidation: vi.fn(),
  getRedisCacheClient: () => ({ ...mocks, status: "ready" }),
}));
vi.mock("../job-queue.server", () => ({
  enqueueNataDispatch: mocks.send,
  scheduleNataScan: mocks.schedule,
}));
vi.mock("../natagamestore/qris.server", async (original) => ({
  ...(await original<typeof import("../natagamestore/qris.server")>()),
  loadNataCandidates: mocks.list,
  checkAndSettleNataOrderQris: mocks.verify,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from(table: string) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        gt() {
          return this;
        },
        not() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return {
            data:
              table === "nata_orders"
                ? [100, 200].map((amount) => ({
                    id: String(amount),
                    qr_reservation_id: `r${amount}`,
                    created_at: new Date().toISOString(),
                    payable_amount_idr: amount,
                  }))
                : [],
          };
        },
      };
    },
  },
}));

it("backs off with age and rejects incomplete amount lists", () => {
  expect([0, 15000, 60000, 300000].map(nataPollMs)).toEqual([2000, 3000, 5000, 10000]);
  expect(candidateAmounts([{ amount: 100 }, { amount: 100 }])).toEqual(new Set([100]));
  expect(candidateAmounts([{ amount: "100" }])).toBeNull();
  expect(candidateAmounts(Array(100).fill({ amount: 1 }))).toBeNull();
});

it("shares overlapping checks, skips a remote lock and recovers after release", async () => {
  const run = vi.fn(async () => ({ checked: true, paid: true }));
  mocks.set.mockResolvedValue("OK");
  await Promise.all([singleCheck("x", run), singleCheck("x", run)]);
  expect(run).toHaveBeenCalledTimes(1);
  mocks.set.mockResolvedValueOnce(null);
  expect((await singleCheck("x", run)).checked).toBe(false);
  await singleCheck("x", run);
  expect(run).toHaveBeenCalledTimes(2);
});

it("filters two orders with one list and only dispatches confirmed payment", async () => {
  mocks.list.mockResolvedValue(new Set([200]));
  mocks.verify.mockResolvedValueOnce({ paid: false }).mockResolvedValueOnce({ paid: true });
  Object.assign(mocks, { pipeline: () => ({ set: vi.fn(), length: 0 }) });
  await scanNataPayments();
  expect(mocks.list).toHaveBeenCalledTimes(1);
  expect(mocks.verify).toHaveBeenCalledTimes(1);
  expect(mocks.send).not.toHaveBeenCalled();
  await scanNataPayments();
  expect(mocks.send).toHaveBeenCalledExactlyOnceWith("200");
});
