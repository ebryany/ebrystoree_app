import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  DeliveryChart,
  deliveryStats,
  OrderTimeline,
} from "@/components/natagamestore/admin/nata-delivery-chart";
import { MemberLibrary, NataMissions, Reorder } from "@/components/natagamestore/nata-library";
import { orderReadKey } from "@/lib/natagamestore/library.functions";
import type { NataGuestOrderView } from "@/lib/natagamestore/types";
vi.mock("@/lib/natagamestore/storefront.functions", () => ({ getNataMemberState: vi.fn() }));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator() {
      return this;
    },
    handler(fn: unknown) {
      return fn;
    },
  }),
}));
const order = {
  invoice_number: "NATA-1",
  game_slug: "mlbb",
  game_name: "MLBB",
  product_name: "Diamonds",
  buyer_sku_code: "d1",
  payment_status: "paid",
  fulfillment_status: "succeeded",
  created_at: "2026-12-28T00:00:00Z",
  paid_at: "2026-12-28T00:00:02Z",
  dispatched_at: "2026-12-28T00:00:03Z",
  completed_at: "2026-12-28T00:00:06Z",
};
describe("Nata member and admin", () => {
  it("counts paid orders by SKU and shows dispatch time", () => {
    const orders = [
      order,
      { ...order, fulfillment_status: "review" },
      { ...order, payment_status: "expired" },
    ];
    expect(deliveryStats(orders)[0]).toMatchObject({ paid: 2, success: 1 });
    expect(
      renderToStaticMarkup(<DeliveryChart orders={orders} product="" onProduct={() => {}} />),
    ).toContain("50% terkirim");
    expect(renderToStaticMarkup(<OrderTimeline order={order} />)).toContain("1.00 detik");
  });
  it("only reorders successful transactions without exposing game IDs in links", () => {
    const data = { ...order, target_user_id: "998877" } as NataGuestOrderView;
    const html = renderToStaticMarkup(<Reorder order={data} owner="a" />);
    expect(html).toContain("/topup/mlbb?sku=d1");
    expect(html).not.toContain("998877");
    expect(
      renderToStaticMarkup(
        <Reorder order={{ ...data, wallet_refund_state: "credited" }} owner="a" />,
      ),
    ).toBe("");
  });
  it("updates read status on fulfillment change and shows claimable milestones", () => {
    const qc = new QueryClient();
    qc.setQueryData(["nata-library", "a"], {
      count: 5,
      owner: "a",
      rows: [
        { kind: "badge", item_key: "1" },
        { kind: "read", item_key: orderReadKey({ ...order, fulfillment_status: "pending" }) },
      ],
    });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemberLibrary owner="a" orders={[order as NataGuestOrderView]} />
        <NataMissions owner="a" />
      </QueryClientProvider>,
    );
    expect(html).toContain("1 baru");
    expect(html).toContain("Member Gold");
    expect(html).toContain("Dikoleksi");
    expect(html).toContain("Klaim lencana");
    qc.clear();
  });
});
