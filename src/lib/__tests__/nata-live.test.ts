import { expect, it, vi } from "vitest";
import { liveStream } from "../natagamestore/live.server";
const mocks = vi.hoisted(() => ({
  member: vi.fn(),
  admin: vi.fn(),
  invoice: vi.fn(),
  emit: (_: { payload: { invoice?: string; member?: string } }) => {},
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    channel: () => ({
      on(_: string, __: unknown, emit: typeof mocks.emit) {
        mocks.emit = emit;
        return this;
      },
      subscribe(fn: (s: string) => void) {
        fn("SUBSCRIBED");
      },
    }),
  },
}));
vi.mock("../natagamestore/member.server", () => ({ readCurrentNataMember: mocks.member }));
vi.mock("../natagamestore/auth.server", () => ({ requireNataPermission: mocks.admin }));
vi.mock("../natagamestore/storefront.functions", () => ({ getNataGuestInvoice: mocks.invoice }));
const request = (scope: object, origin = "https://natagamestore.com") => {
  const body = JSON.stringify(scope);
  return liveStream(
    new Request("https://natagamestore.com/api/public/nata-live", {
      method: "POST",
      body,
      headers: {
        host: "natagamestore.com",
        origin,
        "content-type": "application/json",
        "content-length": String(body.length),
      },
    }),
  );
};
it("denies cross-origin access, spoofed owner and unauthorized subscriptions", async () => {
  expect((await request({ type: "admin" }, "https://elsewhere.test")).status).toBe(403);
  expect((await request({ type: "member", id: "other" })).status).toBe(400);
  mocks.admin.mockRejectedValue(new Error());
  mocks.invoice.mockResolvedValue({ ok: false });
  expect((await request({ type: "member" })).status).toBe(401);
  expect((await request({ type: "admin" })).status).toBe(401);
  expect((await request({ type: "invoice", invoiceNumber: "NATA-1" })).status).toBe(401);
});
it("only sends invalidations for the authorized member and invoice", async () => {
  mocks.member.mockResolvedValue({ id: "a" });
  mocks.invoice.mockResolvedValue({ ok: true, order: { invoice_number: "NATA-1" } });
  for (const scope of [{ type: "member" }, { type: "invoice", invoiceNumber: "NATA-1" }]) {
    const reader = (await request(scope)).body!.getReader();
    const read = async () => new TextDecoder().decode((await reader.read()).value);
    expect(await read()).toBe("data: ready\n\n");
    const received = vi.fn();
    const next = read().then(received);
    mocks.emit({ payload: { member: "b", invoice: "NATA-2" } });
    await new Promise((resolve) => setImmediate(resolve));
    expect(received).not.toHaveBeenCalled();
    mocks.emit({ payload: { member: "a", invoice: "NATA-1" } });
    await next;
    expect(received).toHaveBeenCalledWith("data: refresh\n\n");
    await reader.cancel();
  }
});
